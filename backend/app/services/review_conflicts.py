"""
Module:   review_conflicts
Purpose:  Keep a review out of the public list and the rating once its author
          has a conflict of interest with the business: she now owns it or
          works there (producer_staff), or she owns or works at a business
          sharing one of its categories (a direct competitor).
Touches:  producer_reviews, users, producer_staff, producer_categories (read);
          producers.avg_rating / reviews_count (write, via the recompute).
Does NOT: write ProducerReview.is_hidden. Hidden still means "an admin hid it"
          (routers/reviews.py, MEH-2348) — a conflict is computed on every read,
          so it lifts by itself when the conflict ends (business deleted,
          categories changed). It does not block NEW reviews either; that is
          routers/reviews.py guard 2 / 2b (MEH-2076).
Related:  routers/reviews.py:_shares_category (the same intersection rule, for
          the write guard) · routers/producer_claim.py · routers/auth.py
          upgrade path · routers/producer_me.py + services/admin_producer_writes.py
          category writes (the recompute triggers).
History:  MEH-3258 (creation — grill retro D2, Sapir 14/11).
"""

import logging
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import and_, exists, func, or_
from sqlalchemy.orm import Session, aliased
from sqlalchemy.sql.elements import ColumnElement

from app.models import Producer, ProducerCategory, ProducerReview, User
from app.models.producer_staff import ProducerStaff

logger = logging.getLogger(__name__)


def _author_is_of(producer_id: Any, *outer: Any) -> ColumnElement[bool]:
    """The author's account owns this business, or works there (MEH-4900).
    `outer`: the other table of the enclosing query `producer_id` is from."""
    author, staff = aliased(User), aliased(ProducerStaff)
    return or_(
        exists()
        .where(author.id == ProducerReview.user_id, author.producer_id == producer_id)
        .correlate(ProducerReview, *outer),
        exists()
        .where(
            staff.user_id == ProducerReview.user_id,
            staff.status == "active",
            staff.producer_id == producer_id,
        )
        .correlate(ProducerReview, *outer),
    )


def _owner_conflict() -> ColumnElement[bool]:
    return _author_is_of(ProducerReview.producer_id)


def _competitor_conflict() -> ColumnElement[bool]:
    """EXISTS: the author is of a business whose category set intersects the
    reviewed one's — the same intersection as reviews._shares_category."""
    mine = aliased(ProducerCategory)
    theirs = aliased(ProducerCategory)
    return exists().where(
        mine.producer_id != ProducerReview.producer_id,
        theirs.producer_id == ProducerReview.producer_id,
        theirs.category_id == mine.category_id,
        _author_is_of(mine.producer_id, mine),
    )


def conflict_free() -> ColumnElement[bool]:
    """Filter clause for every public read and aggregate of reviews.

    Correlates to the ProducerReview in the enclosing query."""
    return and_(~_owner_conflict(), ~_competitor_conflict())


def conflict_kind_columns() -> tuple[Any, Any]:
    """For /admin/reviews: two boolean columns (owner, competitor) to select
    beside each ProducerReview — why a review that is not hidden is still off
    the public page. One query, no per-row lookup."""
    return (
        _owner_conflict().label("conflict_owner"),
        _competitor_conflict().label("conflict_competitor"),
    )


def works_at(db: Session, user: User) -> Any:
    """The business this account handles orders for, or None."""
    return (
        db.query(ProducerStaff.producer_id)
        .filter(ProducerStaff.user_id == user.id, ProducerStaff.status == "active")
        .scalar()
    )


def recompute_producer_rating(producer_id: UUID, db: Session) -> None:
    """Recompute avg_rating + reviews_count from the public reviews: not hidden
    by an admin and not in conflict (MEH-3258).

    The business row is held before counting (MEH-4467): of two reviews saved in
    the same moment, the one that counted first must not write last. FOR NO KEY
    UPDATE, so a new review or order of the business does not wait for it."""
    producer = (
        db.query(Producer)
        .filter(Producer.id == producer_id)
        .populate_existing()
        .with_for_update(key_share=True)
        .first()
    )
    if producer is None:
        return
    row = (
        db.query(
            func.avg(ProducerReview.stars).label("avg"),
            func.count(ProducerReview.id).label("cnt"),
        )
        .filter(
            ProducerReview.producer_id == producer_id,
            ProducerReview.is_hidden.is_(False),
            conflict_free(),
        )
        .one()
    )
    producer.avg_rating = float(row.avg) if row.avg is not None else 0.0  # type: ignore[assignment]
    producer.reviews_count = int(row.cnt or 0)  # type: ignore[assignment]
    db.commit()


def shown_rating(average: float | None) -> float:
    """The average as the site writes it, for the assistant and the MCP.

    One digit, a half goes up: 4.25 is 4.3, as Number(avg).toFixed(1) says on
    the page (ui/RatingCompact.jsx). round() goes to the even digit, 4.2.
    Decimal reads the float exactly, as toFixed does, so they always agree."""
    return float(Decimal(average or 0).quantize(Decimal("0.1"), ROUND_HALF_UP))


def _recompute_all(db: Session, producer_ids: set[Any]) -> None:
    # Runs after the caller's own commit, so a failure here must not turn a
    # saved change into a 500. Fail-open per business, logged; the next
    # review write on that business recomputes it again.
    for pid in producer_ids:
        try:
            recompute_producer_rating(pid, db)
        except Exception:  # noqa: BLE001 — post-commit side effect, fail-open
            db.rollback()
            logger.exception("review_conflicts: recompute failed for %s", pid)


def _people_of(db: Session, producer_id: Any) -> list[Any]:
    """User ids of the business's owners and of whoever works there now."""
    owners = db.query(User.id).filter(User.producer_id == producer_id)
    staff = db.query(ProducerStaff.user_id).filter(
        ProducerStaff.producer_id == producer_id, ProducerStaff.status == "active"
    )
    return [r[0] for r in owners.union(staff)]


def reviewed_by_owners_of(db: Session, producer_id: Any) -> set[Any]:
    """Businesses reviewed by the current owner(s) and staff of `producer_id`. Read
    BEFORE the owners are unlinked (admin delete), recomputed after."""
    people = _people_of(db, producer_id)
    if not people:
        return set()
    return {
        r[0]
        for r in db.query(ProducerReview.producer_id).filter(
            ProducerReview.user_id.in_(people),
            ProducerReview.producer_id != producer_id,
        )
    }


def recompute_after_owner_unlinked(db: Session, producer_ids: set[Any]) -> None:
    """The owner(s) of a business were unlinked (the business was deleted):
    their reviews on other businesses count again."""
    _recompute_all(db, producer_ids)


def recompute_after_owner_linked(db: Session, user_id: Any) -> None:
    """A user just became a business owner (claim, a consumer upgrading at
    registration, or a consumer accepting an owner invite on her existing
    account), or joined or left a business's staff. Every business she reviewed
    may now be in conflict, or out of one."""
    rows = db.query(ProducerReview.producer_id).filter(
        ProducerReview.user_id == user_id
    )
    _recompute_all(db, {r[0] for r in rows})


def recompute_after_categories_changed(
    db: Session, producer_id: Any, category_ids: Any = ()
) -> None:
    """A business's categories changed, or it just went live. Two sets can
    move: reviews ON it by competitors' owners, and reviews BY its own
    owner(s) on other businesses.

    `category_ids` is the PUT payload's value: None means "categories not in
    this save", so nothing moved and nothing is recomputed. The default runs
    it (the approval call site)."""
    if category_ids is None:
        return
    people = _people_of(db, producer_id)
    reviewed: set[Any] = {producer_id}
    if people:
        reviewed |= {
            r[0]
            for r in db.query(ProducerReview.producer_id).filter(
                ProducerReview.user_id.in_(people)
            )
        }
    _recompute_all(db, reviewed)
