"""Producer reviews (1-5 stars + optional body, 10-500 chars).

MEH-103 reviews system:
  - Contact gate: only users who have clicked this specific producer's
    primary CTA may submit a first review. MEH-2204 widened it from
    WhatsApp-only to ANY channel, so it is enforced via
    producer_whatsapp_clicks.user_id OR producer_contact_clicks.user_id.
  - Owner guard: producer owners cannot review their own business.
  - Haiku AI moderation on body text (fail-open — no API key → the review
    publishes; its AI status stays NULL so the next save re-checks, MEH-2390).
  - Admin hide endpoint: PUT /admin/reviews/{id}/hide sets is_hidden=True.
    The hide is sticky (MEH-2348): an author edit keeps it, the author cannot
    delete a hidden review, and only PUT /admin/reviews/{id}/unhide undoes it.
  - Hidden reviews are excluded from public GET endpoints and aggregates.
  - So are conflict-of-interest reviews (MEH-3258): the author now owns the
    business or a same-category one. Computed per read, never stored —
    services/review_conflicts.py.
  - Pagination: GET /producers/{id}/reviews returns 10 per page.

MEH-458: Pydantic schemas live in app.schemas.schemas per ADR-006 R1.
"""

from typing import Any, cast
import math
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy.sql.elements import ColumnElement

from app.config import AI_FAST_MODEL
from app.services.review_ordered_here import (
    ordered_here_user_ids,
    received_an_order,
    signed_up_and_took_place,
)
from app.services import review_photos  # MEH-3034
from app.cloudinary_utils import destroy_image, destroy_removed_images
from app.api_errors import api_error_detail
from app.limits import MAX_REVIEW_PHOTOS
from app.auth import (
    decode_review_invite_token,
    get_current_user,
    get_current_user_optional,
    require_admin,
)
from app.database import get_db
from app.models import (
    ContactClick,
    Producer,
    ProducerReview,
    ReviewPhoto,
    ProducerWhatsAppClick,
    User,
)
from app.rate_limit import limiter, public_read_key
from app.schemas.reviews import AdminReviewPhotoOut  # MEH-3034
from app.schemas.schemas import (
    AdminReviewOut,
    ReviewCreateNested,
    ReviewOut,
    ReviewReplyUpdate,
    ReviewsPage,
)
from app.services import change_notices
from app.services.analytics import is_internal_viewer

# MEH-3258: the aggregate now also drops conflict-of-interest reviews, so it
# lives with that rule. Re-exported under the old name — every call below
# imports it from here.
from app.services.producer_listing import is_business
from app.services.review_conflicts import (
    conflict_kind_columns,
    conflict_free,
    recompute_producer_rating as _recompute_producer_rating,
)
from app.services.review_public_writes import (
    _ReviewTarget,
    _check_reviewable,
    _own_review,
    _save_review,
    apply_review_reply,
)


router = APIRouter(tags=["reviews"])

HAIKU_MODEL = AI_FAST_MODEL  # MEH-2335: single source in app.config


PAGE_SIZE = 10


def public_reviewer_name(full_name: str | None) -> str | None:
    """MEH-3221 (B10): «שם פרטי + אות של משפחה» — shortened on the SERVER.

    The public payload used to carry ``user.name`` in full and the browser
    shortened it (``ReviewsSection.jsx`` ``formatName``), so anyone reading
    the API got every reviewer's full name. Same rule as ``formatName``
    (MEH-2705): the initial is the first LETTER of the last word that has
    one; a single word is returned as is.
    """
    if not full_name or not full_name.strip():
        return None
    parts = full_name.split()
    if len(parts) == 1:
        return parts[0]
    for word in reversed(parts[1:]):
        letter = next((ch for ch in word if ch.isalpha()), None)
        if letter:
            return f"{parts[0]} {letter}."
    return parts[0]


def _reviewer_name(user: User | None) -> str | None:
    """The name a review shows. A Google or Apple sign-up that gave no name got
    the start of her email address as one (auth.py): that is not hers to
    publish, so the review stays unnamed (MEH-4467)."""
    if user is None:
        return None
    name, email = str(user.name or ""), str(user.email or "")
    filled_in = (user.google_id or user.apple_id) and (
        name.strip().lower() == email.split("@")[0].lower()
    )
    return None if filled_in else public_reviewer_name(name)


def _serialize(
    review: ProducerReview,
    viewer: User | None = None,
    ordered_here: set[UUID] | None = None,
) -> ReviewOut:
    # MEH-3221 (B10): no user_id in the public payload — it linked every
    # review by one person across businesses. The client only ever needed
    # "is this one mine", so the server answers exactly that.
    return ReviewOut(
        id=review.id,
        producer_id=review.producer_id,
        is_mine=viewer is not None and str(review.user_id) == str(viewer.id),
        user_name=_reviewer_name(review.user),
        stars=review.stars,
        body=review.body,
        created_at=review.created_at.isoformat() if review.created_at else "",
        # MEH-1039: business-owner reply surfaced in the public GET payload.
        reply=review.reply,
        reply_at=review.reply_at.isoformat()
        if review.reply and review.reply_at
        else None,
        # MEH-4127: «הזמנה דרך מהמקור» — the author received an order from
        # this business through the site.
        ordered_here=review.user_id in (ordered_here or set()),
        # MEH-3034: without the photos the admin hid.
        photos=review_photos.visible_urls(review),
    )


def _ordered_here(
    db: Session, producer_id: UUID, reviews: list[ProducerReview]
) -> set[UUID]:
    """MEH-4127: one query for a whole page of one business's reviews."""
    return ordered_here_user_ids(
        db,
        producer_id,
        [r.user_id for r in reviews if r.producer_id == producer_id],  # type: ignore[misc]
    )


# ---------------------------------------------------------------------------
# Public GET
# ---------------------------------------------------------------------------


def _public_or_hers(viewer: User | None, producer_id: UUID) -> ColumnElement[bool]:
    """Reviews are read where the page is: a live business for everyone, one
    that is not live for its owner and the admin only (MEH-4900)."""
    if is_internal_viewer(viewer, producer_id):
        return Producer.kind == "producer"
    return is_business()


@router.get("/producers/{producer_id}/reviews", response_model=ReviewsPage)
@limiter.limit("60/minute", key_func=public_read_key)
def list_reviews_nested(
    request: Request,
    producer_id: UUID,
    page: int = Query(1, ge=1),
    viewer: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> ReviewsPage:
    """Paginated visible reviews for a producer (10 per page, newest first)."""
    base = (
        db.query(ProducerReview)
        .options(joinedload(ProducerReview.user), selectinload(ProducerReview.photos))
        # MEH-2465: an organizer has no public reviews (ADR-036).
        .join(Producer, Producer.id == ProducerReview.producer_id)
        .filter(
            ProducerReview.producer_id == producer_id,
            ProducerReview.is_hidden.is_(False),
            _public_or_hers(viewer, producer_id),
            # MEH-3258: an author who now owns this business or a competitor.
            conflict_free(),
        )
    )
    total = base.count()
    rows = (
        base.order_by(ProducerReview.created_at.desc(), ProducerReview.id)
        .offset((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .all()
    )
    here = _ordered_here(db, producer_id, rows)
    # MEH-1337: per-star counts over every visible review, not this page.
    # Same visibility filter as `base` (and as _recompute_producer_rating).
    by_star: dict[Any, int] = dict(
        cast(
            "list[tuple[Any, int]]",
            base.with_entities(ProducerReview.stars, func.count(ProducerReview.id))
            .group_by(ProducerReview.stars)
            .all(),
        )
    )
    return ReviewsPage(
        reviews=[_serialize(r, viewer, here) for r in rows],
        total=total,
        page=page,
        pages=max(1, math.ceil(total / PAGE_SIZE)),
        rating_counts={str(n): int(by_star.get(n, 0)) for n in range(1, 6)},
        # Page 1 only: the page reads it once, and «הצגת עוד» needs no answer.
        can_write_first=page == 1 and _can_write_first(db, producer_id, viewer),
    )


# Legacy flat route — kept for backwards compat with any existing clients.
@router.get("/reviews", response_model=list[ReviewOut])
@limiter.limit("60/minute")
def list_reviews(
    request: Request,
    producer_id: UUID,
    viewer: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> list[ReviewOut]:
    reviews = (
        db.query(ProducerReview)
        .options(joinedload(ProducerReview.user), selectinload(ProducerReview.photos))
        # MEH-2465: an organizer has no public reviews (ADR-036).
        .join(Producer, Producer.id == ProducerReview.producer_id)
        .filter(
            ProducerReview.producer_id == producer_id,
            ProducerReview.is_hidden.is_(False),
            _public_or_hers(viewer, producer_id),
            conflict_free(),  # MEH-3258
        )
        .order_by(ProducerReview.created_at.desc())
        .all()
    )
    here = _ordered_here(db, producer_id, reviews)
    return [_serialize(r, viewer, here) for r in reviews]


# ---------------------------------------------------------------------------
# POST — create or update a review (upsert, one per user per producer)
# ---------------------------------------------------------------------------


def _invited_by_token(review_token: str | None, producer_id: UUID) -> bool:
    """MEH-1428: does a signed review-invite token vouch for THIS producer?

    Verification (signature, expiry, scope) lives in
    decode_review_invite_token; this adds only the producer binding — a token
    minted for another business is a forged claim of contact here. Extracted
    from create_review_nested so the handler stays under ruff's C901 budget
    (it read 11 > 10 with the branch inline).
    """
    if not review_token:
        return False
    claims = decode_review_invite_token(review_token)
    return bool(claims) and cast(dict[str, Any], claims).get("producer_id") == str(
        producer_id
    )


@router.post(
    "/producers/{producer_id}/reviews",
    response_model=ReviewOut,
    status_code=201,
)
@limiter.limit("20/day")
def create_review_nested(  # noqa: PLR0913 — all 6 args are FastAPI-injected (slowapi request, path id, body, BackgroundTasks, auth dep, db dep); MEH-2602 added the owner mail
    request: Request,
    producer_id: UUID,
    data: ReviewCreateNested,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewOut:
    """Submit or update a review.

    Guards (checked in order):
      1. Producer must exist and be live (status approved) — a suspended,
         rejected, draft or pending one is a 404 like a missing one (MEH-2513).
      1b. Producer must be a business — an organizer gets 409 (MEH-2465).
      2. Producer owner cannot review their own business.
      2b. Producer owner cannot review a business sharing a category with
          hers (MEH-2076 — conflict of interest; cross-category stays open).
      3. First-time reviewers must have a click on ANY of this producer's
         contact channels — a WhatsApp click OR a contact click (MEH-2204) —
         or a review link (MEH-1428), or an order this business handed
         over: a product order or a rescue bag (MEH-4242), or a sign-up
         to its event or workshop that took place (MEH-4467).
      4. Body is moderated by Haiku (fail-open).
    """
    _check_reviewable(db, producer_id, user)
    existing_review = _own_review(db, producer_id, user)
    source = _contact_proof(db, data.review_token, producer_id, user, existing_review)
    # MEH-3034: a refused photo (not her review upload) is a 403 before the
    # text is written, so nothing half-saves.
    if data.photo_urls is not None:
        review_photos.check_photos(db, existing_review, user, data.photo_urls)
    review = _save_review(
        db,
        background_tasks,
        _ReviewTarget(producer_id=producer_id, user=user, source=source),
        data,
        existing_review,
    )
    if data.photo_urls is not None:
        removed = review_photos.sync_photos(db, review, user, data.photo_urls)
        db.commit()
        # MEH-375 order: free the removed photos only after the commit.
        # destroy_removed_images keeps an asset another row still uses.
        destroy_removed_images(removed, [], context="reviews.sync_photos", db=db)
    review = (
        db.query(ProducerReview)  # type: ignore[assignment]
        .options(joinedload(ProducerReview.user), selectinload(ProducerReview.photos))
        .filter(ProducerReview.id == review.id)
        .first()
    )
    return _serialize(review, user, _ordered_here(db, producer_id, [review]))


def _contact_proof(
    db: Session,
    review_token: str | None,
    producer_id: UUID,
    user: User,
    existing_review: ProducerReview | None,
) -> str:
    """Guard 3: how this reviewer proved contact — the `source` a new review
    is stored with. Raises the 403 when there is no proof."""
    # Guard: a first-time review requires prior contact with the business —
    # through ANY channel, not only WhatsApp.
    #
    # MEH-2204: this used to read producer_whatsapp_clicks alone. Once the
    # question chips and CTAs started following the declared primary channel,
    # a phone/email/website/instagram/facebook/external_order-primary business
    # renders zero wa.me links — so its customers could not satisfy this gate
    # by any action the page offered them. The 403 told them to press a button
    # that is not on the page, and first reviews were structurally impossible
    # for every non-WhatsApp business. The trust model is unchanged: a click on
    # the business's own primary CTA is the proof of contact, and which channel
    # that CTA opens is the owner's choice, not the reviewer's.
    #
    # Two short-circuiting EXISTS rather than one OR/UNION across the tables:
    # they are unrelated tables with no join key beyond the pair being matched,
    # and Python's `or` means a WhatsApp click never issues the second query.
    # That keeps the pre-existing WhatsApp path identical in both result and
    # query count — the regression criterion this ticket is held to.
    # Both columns are indexed (models.py: producer_id and user_id on each).
    #
    # MEH-1428 chunk 1: a signed "request a review" token (the `rt` param on
    # the link the owner shares, forwarded as `review_token`) is the THIRD way
    # through this gate. The owner asking for the review is itself the proof
    # of contact. The token must verify (signature, expiry, scope — all inside
    # decode_review_invite_token) AND name THIS producer; a token minted for
    # another business is a forged claim of contact here and gets the same
    # 403 as no token at all. It is checked before the click queries so a
    # link-holder costs zero click reads, and a bad token simply falls through
    # to the click path — a customer who clicked AND pasted a stale link is
    # still a customer who clicked. Same detail on every failure: the reviewer
    # learns nothing about WHICH proof was rejected.
    if _invited_by_token(review_token, producer_id):
        return "invite_link"
    if existing_review is None:
        clicked = (
            db.query(ProducerWhatsAppClick.id)
            .filter(
                ProducerWhatsAppClick.producer_id == producer_id,
                ProducerWhatsAppClick.user_id == user.id,
            )
            .first()
        ) or (
            db.query(ContactClick.id)
            .filter(
                ContactClick.producer_id == producer_id,
                ContactClick.user_id == user.id,
            )
            .first()
        )
        if clicked:
            return "click"
        # MEH-4242: an order the business handed over (a product order or a
        # rescue bag) is proof of contact too — the strongest there is. Last,
        # so the click and link paths keep their query count.
        if received_an_order(db, producer_id, user.id):  # type: ignore[arg-type]
            return "order"
        # A sign-up on the site to an event or a workshop that took place.
        if signed_up_and_took_place(db, producer_id, user):
            return "signup"
        raise HTTPException(
            status_code=403,
            detail="אפשר לכתוב ביקורת עד 90 יום אחרי פנייה לבית העסק. צרו קשר דרך הכפתורים שבעמוד, ואז תוכלו לכתוב.",
        )
    return "click"  # an edit: the source was set at creation and is kept


def _can_write_first(db: Session, producer_id: UUID, viewer: User | None) -> bool:
    """MEH-4242: whether POST /producers/{id}/reviews would take a first review
    from this viewer. It asks the same guards, so the form on the business page
    opens exactly where the write is accepted: for a buyer whose bag or order
    was handed over, who never pressed a contact button in this browser.

    False once she has a review: the page opens that one by `is_mine`, and one
    that is not on page 1 (or is hidden) must not open as an empty form that
    would overwrite it. An invite link is not asked about: its token is in the
    browser, which already opens the form by it."""
    if viewer is None:
        return False
    try:
        _check_reviewable(db, producer_id, viewer)
        if _own_review(db, producer_id, viewer) is not None:
            return False
        _contact_proof(db, None, producer_id, viewer, None)
    except HTTPException:
        return False
    return True


# ---------------------------------------------------------------------------
# DELETE — owner or admin
# ---------------------------------------------------------------------------


@router.delete("/reviews/{review_id}", response_model=None)
@limiter.limit("30/hour")  # MEH-3022
def delete_review(
    request: Request,  # required by slowapi (MEH-3022)
    review_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # Locked: of two presses at once, one deletes and the other finds nothing.
    review = db.get(ProducerReview, review_id, with_for_update=True)
    if not review:
        raise HTTPException(status_code=404, detail="ביקורת לא נמצאה")
    is_owner = review.user_id == user.id
    is_admin = getattr(user, "role", None) == "admin"
    # MEH-1001: a stranger (non-owner, non-admin) gets 404 (not 403) so the
    # review's existence isn't leaked. Admin-override preserved above.
    if not (is_owner or is_admin):
        raise HTTPException(status_code=404, detail="ביקורת לא נמצאה")
    # MEH-2348: the author may not delete a review an admin hid — delete +
    # repost would publish a fresh, visible review and undo the hide. Same
    # 404 as a stranger (MEH-1001 style); the admin override stays.
    if review.is_hidden and not is_admin:
        raise HTTPException(status_code=404, detail="ביקורת לא נמצאה")
    # MEH-3034: the same for a review with a photo the admin hid. The hidden
    # row is the record that stops the photo coming back; deleting the review
    # would delete it with the review.
    if not is_admin and any(p.is_hidden for p in review.photos):
        raise HTTPException(status_code=404, detail=_ADMIN_REVIEW_NOT_FOUND)
    producer_id = review.producer_id
    photo_urls = review_photos.all_urls(review)
    # A hidden one was told when it was hidden.
    author_id = None if is_owner or review.is_hidden else review.user_id
    db.delete(review)
    if author_id is not None:
        change_notices.review_deleted(db, author_id, producer_id)
    db.commit()
    for url in photo_urls:  # MEH-3034: after the commit (MEH-375 order)
        destroy_image(url, context="reviews.delete_review photo", db=db)
    _recompute_producer_rating(producer_id, db)  # type: ignore[arg-type]
    return {"detail": "Review deleted"}


# ---------------------------------------------------------------------------
# PUT reply — business-owner only (MEH-1039)
# ---------------------------------------------------------------------------


@router.put("/reviews/{review_id}/reply", response_model=ReviewOut)
@limiter.limit("30/hour")  # MEH-3022
def set_review_reply(  # noqa: PLR0913 — all args are FastAPI-injected; MEH-3022 added the slowapi request
    request: Request,  # required by slowapi (MEH-3022)
    review_id: UUID,
    data: ReviewReplyUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewOut:
    """Set/edit the business-owner's reply to a review. Owner-only — only the
    reviewed producer's owner (review.producer_id == user.producer_id) may
    reply; anyone else gets 404 so the review's existence isn't leaked
    (MEH-1001 convention). NO admin override — a reply is the business's own
    voice. An empty/blank reply clears it.
    """
    review = db.query(ProducerReview).filter(ProducerReview.id == review_id).first()
    if not review:
        raise HTTPException(status_code=404, detail="ביקורת לא נמצאה")
    # Owner = the producer the review is about. NO admin override (MEH-1039).
    if user.producer_id is None or str(review.producer_id) != str(user.producer_id):
        raise HTTPException(status_code=404, detail="ביקורת לא נמצאה")
    apply_review_reply(db, user, review, data, background_tasks)

    review = cast(  # re-read of the row just committed
        ProducerReview,
        db.query(ProducerReview)
        .options(joinedload(ProducerReview.user), selectinload(ProducerReview.photos))
        .filter(ProducerReview.id == review.id)
        .first(),
    )
    return _serialize(
        review,
        None,
        _ordered_here(db, review.producer_id, [review]),  # type: ignore[arg-type]
    )


# ---------------------------------------------------------------------------
# Admin endpoints
# ---------------------------------------------------------------------------


# MEH-2389: /admin/reviews drops the row on this 404 ("deleted elsewhere") and
# recognises it by `code`, not by the wording — {code, message} per MEH-1943.
_ADMIN_REVIEW_NOT_FOUND = {"code": "review_not_found", "message": "ביקורת לא נמצאה"}
# MEH-2381: "keep hidden" names the edit it saw; a newer edit must not be
# cleared unseen. /admin/reviews reloads the list on this code.
_ADMIN_REVIEW_CHANGED = {
    "code": "review_changed",
    "message": "הביקורת נערכה שוב מאז שהעמוד נטען",
}


def _iso_or_none(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


@router.put("/admin/reviews/{review_id}/hide", response_model=None)
def hide_review(
    review_id: UUID,
    seen: str | None = Query(None, max_length=40),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Set is_hidden=True on a review. Recomputes producer aggregates.

    MEH-2381: `seen` is the edited_after_hidden_at the admin's page showed
    ("keep hidden"). The row is read FOR UPDATE, so an author edit that
    commits first is what this compares against; a mismatch is 409 and the
    marker stays.
    """
    review = (
        db.query(ProducerReview)
        .filter(ProducerReview.id == review_id)
        .with_for_update()
        .first()
    )
    if not review:
        raise HTTPException(status_code=404, detail=_ADMIN_REVIEW_NOT_FOUND)
    if seen is not None and seen != _iso_or_none(review.edited_after_hidden_at):  # type: ignore[arg-type]
        db.rollback()
        raise HTTPException(status_code=409, detail=_ADMIN_REVIEW_CHANGED)
    was = bool(review.is_hidden), review.edited_after_hidden_at is not None
    review.is_hidden = True  # type: ignore[assignment]
    # MEH-2381: hiding (or re-hiding, "keep hidden") means the admin has seen
    # the current text.
    review.edited_after_hidden_at = None  # type: ignore[assignment]
    change_notices.review_visibility(db, review, *was)
    db.commit()
    _recompute_producer_rating(review.producer_id, db)  # type: ignore[arg-type]
    return {"detail": "Review hidden", "id": str(review_id)}


@router.put("/admin/reviews/{review_id}/unhide", response_model=None)
def unhide_review(
    review_id: UUID,
    seen: str | None = Query(None, max_length=40),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-2348: set is_hidden=False — the only way a hidden review returns.
    Recomputes producer aggregates.

    MEH-4467: `seen` as in hide_review: a text its author edited after the
    admin's page loaded is not published unread. Empty = the page showed no
    edit; left out = not checked.
    """
    review = (
        db.query(ProducerReview)
        .filter(ProducerReview.id == review_id)
        .with_for_update()
        .first()
    )
    if not review:
        raise HTTPException(status_code=404, detail=_ADMIN_REVIEW_NOT_FOUND)
    if seen is not None and (seen or None) != _iso_or_none(
        review.edited_after_hidden_at  # type: ignore[arg-type]
    ):
        db.rollback()
        raise HTTPException(status_code=409, detail=_ADMIN_REVIEW_CHANGED)
    was = bool(review.is_hidden), review.edited_after_hidden_at is not None
    review.is_hidden = False  # type: ignore[assignment]
    review.edited_after_hidden_at = None  # type: ignore[assignment]  # MEH-2381: public again
    change_notices.review_visibility(db, review, *was)
    db.commit()
    _recompute_producer_rating(review.producer_id, db)  # type: ignore[arg-type]
    return {"detail": "Review unhidden", "id": str(review_id)}


@router.put("/admin/reviews/{review_id}/clear-reply", response_model=None)
def clear_review_reply(
    review_id: UUID,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3259: remove the business owner's reply to a review. The review
    itself is untouched; the business can write a new reply, which is checked
    by the AI again. The business gets an email."""
    review = (
        db.query(ProducerReview)
        .filter(ProducerReview.id == review_id)
        .with_for_update()
        .first()
    )
    if not review:
        raise HTTPException(status_code=404, detail=_ADMIN_REVIEW_NOT_FOUND)
    had_reply = bool(review.reply)
    review.reply = None  # type: ignore[assignment]
    review.reply_ai_moderation_status = None  # type: ignore[assignment]
    if had_reply:
        change_notices.reply_removed(db, review)
    db.commit()
    return {"detail": "Reply removed", "id": str(review_id)}


@router.get("/admin/reviews", response_model=list[AdminReviewOut])
def admin_list_reviews(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AdminReviewOut]:
    """All reviews (including hidden) for moderation."""
    owner_col, competitor_col = conflict_kind_columns()  # MEH-3258
    rows = (
        db.query(ProducerReview, owner_col, competitor_col)
        .options(
            joinedload(ProducerReview.user),
            joinedload(ProducerReview.producer),
            selectinload(ProducerReview.photos),  # MEH-3034
        )
        .order_by(ProducerReview.created_at.desc())
        .all()
    )
    return [
        AdminReviewOut(
            id=r.id,
            producer_id=r.producer_id,
            producer_name=r.producer.name if r.producer else None,
            user_id=r.user_id,
            user_name=r.user.name if r.user else None,
            user_email=r.user.email if r.user else None,
            stars=r.stars,
            body=r.body,
            is_hidden=r.is_hidden,
            created_at=r.created_at.isoformat() if r.created_at else "",
            # MEH-1428: how she passed the contact gate.
            source=r.source,
            # MEH-2349: "APPROVED" | "FLAGGED" | None (no body / predates it).
            ai_moderation_status=r.ai_moderation_status,
            # MEH-2381: None = not edited since the last hide/unhide.
            edited_after_hidden_at=_iso_or_none(r.edited_after_hidden_at),
            # MEH-3258: "owner" | "competitor" | None — why a review that is
            # not hidden still stays off the public page and the rating.
            conflict="owner" if is_owner else ("competitor" if is_competitor else None),
            # MEH-3259: the owner reply + its verdict.
            reply=r.reply,
            reply_at=_iso_or_none(r.reply_at) if r.reply else None,
            reply_ai_moderation_status=r.reply_ai_moderation_status,
            # MEH-3034: every photo, hidden ones included.
            photos=[AdminReviewPhotoOut.model_validate(p) for p in r.photos],
        )
        for r, is_owner, is_competitor in rows
    ]


def _set_photo_hidden(db: Session, photo_id: UUID, hidden: bool) -> dict[str, Any]:
    not_found = HTTPException(
        status_code=404,
        detail=api_error_detail("review_photo_not_found", "התמונה לא נמצאה"),
    )
    photo = db.query(ReviewPhoto).filter(ReviewPhoto.id == photo_id).first()
    if photo is None:
        raise not_found
    # The review row first, the same lock an author's photo sync takes
    # (review_photos.lock_review), then the photo re-read: a sync that ran
    # meanwhile may have replaced it.
    review = (
        db.query(ProducerReview).filter(ProducerReview.id == photo.review_id).first()
    )
    if review is None:
        raise not_found
    review_photos.lock_review(db, review)
    photo = (
        db.query(ReviewPhoto)
        .filter(ReviewPhoto.id == photo_id)
        .populate_existing()
        .first()
    )
    if photo is None:
        raise not_found
    if not hidden and photo.is_hidden:
        # Unhide would show a 4th photo: the author added one after the hide,
        # and her next save (max 3) would then be a 422.
        if review_photos.visible_count(review) >= MAX_REVIEW_PHOTOS:
            raise HTTPException(
                status_code=409,
                detail=api_error_detail(
                    "review_photo_unhide_full",
                    "בביקורת כבר יש 3 תמונות מוצגות. אפשר להסתיר אחת מהן ואז להחזיר את זו.",
                ),
            )
    review_photos.hide_everywhere(db, photo, hidden)
    db.commit()
    return {"id": str(photo_id), "is_hidden": hidden}


@router.put("/admin/review-photos/{photo_id}/hide", response_model=None)
def hide_review_photo(
    photo_id: UUID,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3034: hide one photo of a review; the review stays up. The author
    cannot bring it back by editing (review_photos.check_photos)."""
    return _set_photo_hidden(db, photo_id, True)


@router.put("/admin/review-photos/{photo_id}/unhide", response_model=None)
def unhide_review_photo(
    photo_id: UUID,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3034: show a photo the admin hid again."""
    return _set_photo_hidden(db, photo_id, False)
