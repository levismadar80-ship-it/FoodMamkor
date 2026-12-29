"""
Module:   admin_owned_merge
Purpose:  Two pages of one business, each with its own account (the Farmerim
          case, 26/11): the admin sees, on a business's edit page, every page
          that shares a phone, email, Instagram, website or Facebook with it,
          and merges a never-public one into the page she opened. One page
          remains; the other page's account is unlinked (MEH-3885).
Touches:  producers (the kept row; the other row is deleted through
          admin_delete_producer), every child table of producers (re-pointed by
          services/owned_merge_policy.py), users (unlinked by the delete),
          admin_audit. Background: one email to each owner (Resend).
Does NOT: merge a page that was ever public (approved / inactive / rejected),
          an ownerless admin draft (routers/admin_draft_merge.py does that, the
          other way round), decide what matches (services/business_identity.py),
          make the other account staff of the kept page — that is the kept
          page's owner's grant — or change the kept page's status (a draft is
          sent for review by its own owner, not by the other account's click).
          A reviewed kept page takes no content at all (owned_merge_policy).
Related:  routers/admin_draft_merge.py (the same lock order and delete) ·
          routers/admin.py admin_delete_producer · services/product_order_guards.py
          refuse_delete_with_open_orders (what an open order is).
History:  MEH-3885 (creation).
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any
from uuid import UUID

import structlog
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.limits import MAX_PRODUCTS
from app.models import Favorite, Producer, ProducerReview, ProductOrder, User
from app.rate_limit import limiter
from app.routers.admin import admin_delete_producer
from app.schemas.schemas import (
    AdminIdentityMatchesOut,
    AdminIdentityMatchOut,
    OwnedMergeOut,
    OwnedMergeRequest,
)
from app.services import (
    admin_audit,
    admin_passkey,
    billing_account,
    billing_track,
    product_lead_days,
)
from app.services import owned_merge_policy as policy
from app.services.business_identity import mask_email, matches_for_producer
from app.services.draft_merge_emails import (
    MergedPage,
    send_keep_owner_merged,
    send_other_owner_merged,
)
from app.services.product_order_guards import (
    has_open_orders,
    refuse_delete_with_open_orders,
)
from app.services.review_conflicts import (
    recompute_after_owner_unlinked,
    reviewed_by_owners_of,
)
from app.services.producer_queries import get_producer_or_404

logger = structlog.get_logger("mehamakor.admin_owned_merge")

router = APIRouter(prefix="/admin", tags=["admin"])

# Only a page that was never public may go (decision D1).
NEVER_PUBLIC = ("draft", "pending")

# Every refusal a person reads, one literal call each (MEH-1943 error copy:
# the same words are error.api.<code> in he.json / en.json).
REFUSALS: dict[str, dict[str, Any]] = {
    "merge_same_page": api_error_detail("merge_same_page", "אי אפשר לאחד עמוד עם עצמו"),
    "merge_other_public": api_error_detail(
        "merge_other_public",
        "אפשר לאחד לכאן רק עמוד שעוד לא פורסם (טיוטה או ממתין לבדיקה)",
    ),
    "merge_kind_mismatch": api_error_detail(
        "merge_kind_mismatch", "שני העמודים מסוגים שונים, אז אי אפשר לאחד אותם"
    ),
    "merge_keep_no_owner": api_error_detail(
        "merge_keep_no_owner",
        "לעמוד הזה אין בעלים. טיוטה בלי בעלים מעבירים לבעלים מרשימת בתי העסק",
    ),
    "merge_other_no_owner": api_error_detail(
        "merge_other_no_owner",
        "לעמוד השני אין בעלים. טיוטה בלי בעלים מעבירים לבעלים מרשימת בתי העסק",
    ),
    "merge_other_admin": api_error_detail(
        "merge_other_admin",
        "לעמוד השני מחובר חשבון מנהלת. צריך לנתק אותו לפני האיחוד",
    ),
    "merge_not_a_match": api_error_detail(
        "merge_not_a_match",
        "אין לשני העמודים טלפון, מייל, אתר או רשת חברתית משותפים, אז אי אפשר לאחד אותם",
    ),
    "merge_open_orders": api_error_detail(
        "merge_open_orders", "לעמוד השני יש הזמנות פתוחות. אפשר לאחד אחרי שיטופלו"
    ),
    "merge_other_was_live": api_error_detail(
        "merge_other_was_live",
        "לעמוד השני כבר היו ביקורות, מועדפים או הזמנות, אז אי אפשר לאחד אותו לכאן",
    ),
    "merge_too_many_rows": api_error_detail(
        "merge_too_many_rows",
        "אחרי האיחוד יהיו בעמוד יותר אירועים, רכישות קבוצתיות או מתכונים מהמותר",
    ),
    "merge_too_many_products": api_error_detail(
        "merge_too_many_products",
        "אחרי האיחוד יהיו בעמוד יותר מ-{max} מוצרים. צריך למחוק כמה לפני",
        max=MAX_PRODUCTS,
    ),
}


def _refuse(code: str) -> HTTPException:
    return HTTPException(status_code=409, detail=REFUSALS[code])


def _owner_accounts(db: Session, producer_id: UUID, *, lock: bool) -> list[User]:
    # Oldest account first: the same «owner» the matches panel shows.
    q = (
        db.query(User)
        .filter(User.producer_id == producer_id)
        .order_by(User.created_at, User.id)
    )
    if lock:
        q = q.with_for_update().populate_existing()
    return q.all()


def _identity_refusal(keep: Producer, other: Producer) -> str | None:
    if keep.id == other.id:
        return "merge_same_page"
    if other.status not in NEVER_PUBLIC:
        return "merge_other_public"
    # A test account never takes a real business, nor an organiser a producer.
    if keep.kind != other.kind or bool(keep.is_test) != bool(other.is_test):
        return "merge_kind_mismatch"
    return None


def _other_owner_refusal(linked: list[User]) -> str | None:
    if not linked:
        return "merge_other_no_owner"
    # MEH-3885 (Fable review): the unlink below resets role to consumer, so an
    # admin linked to the other page would lose /admin. Detach her first.
    if any(u.role == "admin" for u in linked):
        return "merge_other_admin"
    return None


def _size_refusal(db: Session, keep: Producer, other: Producer) -> str | None:
    if not policy.fills(keep):
        return None  # a reviewed page takes nothing, so nothing can overflow
    if policy.products_after(db, keep, other) > MAX_PRODUCTS:
        return "merge_too_many_products"
    if policy.over_cap(db, keep.id, other.id):  # type: ignore[arg-type]
        return "merge_too_many_rows"
    return None


def _refusal(db: Session, keep: Producer, other: Producer, *, lock: bool) -> str | None:
    """The first reason the merge cannot happen, or None. Every refusal is
    decided here, before the first write; the list and the merge share it."""
    checks: tuple[Callable[[], str | None], ...] = (
        lambda: _identity_refusal(keep, other),
        lambda: (
            None
            if _owner_accounts(db, keep.id, lock=lock)  # type: ignore[arg-type]
            else "merge_keep_no_owner"
        ),
        lambda: _other_owner_refusal(_owner_accounts(db, other.id, lock=lock)),  # type: ignore[arg-type]
        lambda: "merge_open_orders" if has_open_orders(db, other.id) else None,
        lambda: "merge_other_was_live" if _was_live(db, other) else None,
        lambda: _size_refusal(db, keep, other),
    )
    for check in checks:
        code = check()
        if code:
            return code
    return None


def _was_live(db: Session, other: Producer) -> bool:
    """`pending` is not proof of «never public»: an approved page can be
    rejected and sent again (Fable review, MEH-3885). There is no approved_at,
    so: a rejection or resubmission on record, or anything only a public page
    collects (a review, a favourite, an order of any status)."""
    if (
        other.rejection_reason
        or other.resubmitted_at
        or (other.resubmission_count or 0)
    ):
        return True
    for model in (ProducerReview, Favorite, ProductOrder):
        if db.query(model.producer_id).filter(model.producer_id == other.id).first():
            return True
    # MEH-3180: so is a booking or a charge. Its account belongs to its own
    # owner, whom the merge unlinks first: nobody would be told what it owes.
    return billing_account.was_billed(db, other.id)


@router.get(
    "/producers/{producer_id}/identity-matches",
    response_model=AdminIdentityMatchesOut,
)
@limiter.limit("120/minute")
def admin_identity_matches(
    request: Request,
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminIdentityMatchesOut:
    """Every business that shares a strong signal with this one, and whether
    it may be merged into it."""
    keep = get_producer_or_404(db, producer_id)
    out: list[AdminIdentityMatchOut] = []
    for m in matches_for_producer(db, producer_id):
        other = db.get(Producer, m.producer_id)
        if other is None:
            continue
        blocked = _refusal(db, keep, other, lock=False)
        out.append(
            AdminIdentityMatchOut(
                producer_id=m.producer_id,
                name=m.name,
                status=m.status,
                owner_email=m.owner_email,
                reasons=list(m.reasons),
                can_merge=blocked is None,
                merge_blocked=REFUSALS[blocked]["message"] if blocked else None,
            )
        )
    return AdminIdentityMatchesOut(matches=out)


@router.post("/producers/{keep_id}/merge-owned", response_model=OwnedMergeOut)
@limiter.limit("30/hour")
def merge_owned_into_this(  # noqa: PLR0913 — request + path + body + three FastAPI deps
    request: Request,
    keep_id: UUID,
    body: OwnedMergeRequest,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OwnedMergeOut:
    other_id = body.other_producer_id
    if keep_id == other_id:
        raise _refuse("merge_same_page")
    # Lock order: both producers in id order, then users (admin_draft_merge.py).
    first, second = sorted((keep_id, other_id), key=str)
    locked = {
        first: get_producer_or_404(db, first, lock=True),
        second: get_producer_or_404(db, second, lock=True),
    }
    keep, other = locked[keep_id], locked[other_id]
    blocked = _refusal(db, keep, other, lock=True)
    if blocked:
        raise _refuse(blocked)
    # MEH-3885 (Fable review): only a page the identity check pairs with this
    # one. The panel offers nothing else; a stale or wrong id must not delete
    # an unrelated business.
    if other_id not in {m.producer_id for m in matches_for_producer(db, keep_id)}:
        raise _refuse("merge_not_a_match")
    refuse_delete_with_open_orders(db, other.id)  # MEH-3263 lock + check, again

    keep_owners = _owner_accounts(db, keep_id, lock=True)
    linked = _owner_accounts(db, other_id, lock=True)
    other_owners = [(u.email, u.name) for u in linked]
    keep_emails = [(u.email, u.name) for u in keep_owners]
    test_cause = bool(
        keep.is_test or other.is_test or any(u.is_test for u in keep_owners + linked)
    )
    fill = policy.fills(keep)
    moved = 0
    if fill:
        delivery = policy.takes_delivery(db, keep, other)
        pickup = policy.takes_pickup(db, keep, other)
        stands = policy.stands_survive(db, keep, other)  # MEH-4423
        policy.copy_owned_fields(
            keep, other, delivery=delivery, pickup=pickup, stands=stands
        )
        db.flush()
        moved = policy.move_owned_rows(
            db, keep, other, delivery=delivery, pickup=pickup
        )
    if other_owners or other.owner_joined_on is not None:
        # MEH-3180: one business, and it joined when its first page did. A page
        # nobody ever took does not count.
        joined: Any = min(billing_track.joined_on(keep), billing_track.joined_on(other))
        keep.owner_joined_on = joined
        db.flush()
    policy.repoint_sources(db, keep_id, other_id)
    # Unlink the other page's accounts HERE, before the delete: with them still
    # linked, delist_business mails each one «your business was deleted»
    # (Fable review). Same three columns admin_delete_producer resets; the
    # reviews they wrote are recomputed after the commit, as it does.
    reviewed = reviewed_by_owners_of(db, other_id)
    demoted = db.query(User).filter(User.producer_id == other_id).all()
    db.query(User).filter(User.producer_id == other_id).update(
        {"producer_id": None, "is_producer": False, "role": "consumer"},
        synchronize_session=False,
    )
    for owner in demoted:
        admin_passkey.forget_all(db, owner)
    # The bulk updates bypassed the session: reload, so the delete below sees
    # an emptied row and its cascade cannot reach a moved row.
    db.expire_all()
    keep = db.query(Producer).filter(Producer.id == keep_id).one()
    if fill:
        product_lead_days.agree_after_merge(db, keep)  # MEH-4145
    keep_name, keep_status = str(keep.name), str(keep.status)
    other_name = str(db.query(Producer.name).filter(Producer.id == other_id).scalar())

    # Commits the merge together with the delete (one transaction).
    admin_delete_producer(other_id, background_tasks, user, db)
    recompute_after_owner_unlinked(db, reviewed)
    admin_audit.note(
        user,
        before={"status": keep_status},
        after={
            "status": keep_status,
            "content_moved": fill,
            "products_moved": moved,
            "accounts_unlinked": len(other_owners),
            "merged_from": str(other_id),
        },
    )
    logger.info(
        "admin_owned_merge.merged",
        keep_id=str(keep_id),
        other_id=str(other_id),
        content_moved=fill,
        products_moved=moved,
    )
    keep_masked = mask_email(keep_emails[0][0])  # type: ignore[arg-type]
    for email, name in other_owners:
        background_tasks.add_task(
            send_other_owner_merged,
            email,  # type: ignore[arg-type]
            name,  # type: ignore[arg-type]
            MergedPage(other_name, keep_masked, fill),
            test_cause=test_cause,
        )
    other_masked = mask_email(other_owners[0][0])  # type: ignore[arg-type]
    for email, name in keep_emails:  # every account linked to the kept page
        background_tasks.add_task(
            send_keep_owner_merged,
            email,  # type: ignore[arg-type]
            name,  # type: ignore[arg-type]
            MergedPage(keep_name, other_masked, fill),
            test_cause=test_cause,
        )
    return OwnedMergeOut(
        producer_id=keep_id,
        status=keep_status,
        products_moved=moved,
        accounts_unlinked=len(other_owners),
        content_moved=fill,
    )
