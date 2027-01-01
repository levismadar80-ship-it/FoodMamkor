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

from dataclasses import dataclass
from typing import Any, Protocol, cast
import logging
import math
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased, joinedload, selectinload
from sqlalchemy.sql.elements import ColumnElement

from app.services.business_owner import owner_account
from app.services.edit_conflict import merge_whole
from app.services.producer_queries import business_not_found
from app.config import AI_FAST_MODEL, ai_fast_request_kwargs
from app.services.experience_moderation import _parse_response_text
from app.services.ai_client import FAST_MAX_RETRIES, FAST_TIMEOUT_S, build_client
from app.services.moderation_prompt import SITE_ROLE, wrap_submission
from app.services.moderation_fail_open import classify_failure, report_fail_open
from app.services.moderation_schemas import REVIEW_VERDICT_SCHEMA
from app.services.review_ordered_here import (
    ordered_here_user_ids,
    received_an_order,
    signed_up_and_took_place,
)
from app.services.sanitization import sanitize_text
from app.services import review_photos  # MEH-3034
from app.cloudinary_utils import destroy_image, destroy_removed_images
from app.api_errors import api_error_detail
from app.limits import MAX_REVIEW_PHOTOS
from app.schemas.rescue import RescueReviewCreate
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
    ProducerCategory,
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
from app.services import change_notices, owner_email_prefs
from app.services.analytics import is_internal_viewer
from app.services.content_notifications import (
    notify_owner_new_review,
    notify_reviewer_reply,
)

# MEH-3258: the aggregate now also drops conflict-of-interest reviews, so it
# lives with that rule. Re-exported under the old name — every call below
# imports it from here.
from app.services.producer_listing import is_business
from app.services.review_conflicts import (
    works_at,
    conflict_kind_columns,
    conflict_free,
    recompute_producer_rating as _recompute_producer_rating,
)
from app.utils.clock import utc_now


router = APIRouter(tags=["reviews"])
log = logging.getLogger(__name__)

HAIKU_MODEL = AI_FAST_MODEL  # MEH-2335: single source in app.config
_ai_client: Any = None


def _get_ai_client() -> Any:
    global _ai_client
    if _ai_client is None:
        # MEH-4467: the customer waits for this check while she sends a review.
        _ai_client = build_client(
            "[reviews]", timeout_s=FAST_TIMEOUT_S, max_retries=FAST_MAX_RETRIES
        )
    return _ai_client


def _checked_ai_status(body: str | None) -> str | None:
    """MEH-2349: moderate ``body`` and return the verdict to store on the row
    — "APPROVED" | "FLAGGED", or None when the moderator failed open
    (MEH-2390: stored as NULL, the review still publishes). REJECTED is never
    stored: it raises the 422 here, before any write. An empty body has no
    text to check: ReviewCreateNested requires one, a rescue bag rating
    (MEH-4242) may be stars only."""
    if not body:
        return None
    verdict = _moderate_review_body(body)
    if verdict == "REJECTED":
        raise HTTPException(
            status_code=422,
            detail="תוכן הביקורת אינו עומד בהנחיות הקהילה שלנו",
        )
    return verdict


def _ai_status_for_write(
    body: str | None, existing: ProducerReview | None
) -> str | None:
    """MEH-2349: an edit that keeps the body keeps its stored verdict, so an
    author cannot re-save a FLAGGED review until a different verdict clears
    the flag. A changed body, a new review, or a NULL status is moderated
    afresh. NULL covers rows that predate the column and (MEH-2390) a
    fail-open: it carries no verdict, so the next save asks the model again."""
    if (
        existing is not None
        and existing.body == body
        and existing.ai_moderation_status is not None
    ):
        return existing.ai_moderation_status  # type: ignore[return-value]
    return _checked_ai_status(body)


def _reply_ai_status(reply: str, review: ProducerReview) -> str | None:
    """MEH-3259: the verdict to store for an owner reply. Same rules as the
    review body (`_ai_status_for_write`): an unchanged reply with a stored
    verdict keeps it, so re-saving a FLAGGED reply cannot clear the flag;
    anything else is checked afresh. REJECTED raises the 422 here."""
    if review.reply == reply and review.reply_ai_moderation_status is not None:
        return review.reply_ai_moderation_status  # type: ignore[return-value]
    verdict = _moderate_reply_text(reply)
    if verdict == "REJECTED":
        raise HTTPException(
            status_code=422,
            detail="תוכן התגובה אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשלוח שוב.",
        )
    return verdict


def _moderate_review_body(body: str | None) -> str | None:
    """Run body text through Haiku. Returns 'APPROVED' | 'FLAGGED' |
    'REJECTED' | None. Fail-open: any error returns None — no verdict. The
    caller publishes the review exactly as for APPROVED (the fail-open
    LOCK); None only keeps the stored status NULL so an unchanged re-save
    is checked again (MEH-2390).
    """
    return _moderate_text(body, "review")


def _moderate_reply_text(text: str | None) -> str | None:
    """MEH-3259: the same check on a business owner's public reply to a
    review — same verdicts, same fail-open. Only the prompt's subject and
    rules differ: a reply answers a customer, so the business's own contact
    details and an invitation to come back are allowed, while insulting the
    reviewer or exposing HER details is REJECTED."""
    return _moderate_text(text, "review_reply")


# MEH-3259: the per-kind half of the moderation prompt —
# (who, task, rules). The review rules are byte-identical to the pre-3259
# prompt. A reply gets its own rules: the business's own phone / site and
# "come try the new batch" are a normal answer, not advertising.
_MODERATION_SUBJECTS: dict[str, tuple[str, str, str]] = {
    "review": (
        f"אתה מודרטור ביקורות לאתר מהמקור — {SITE_ROLE}.",
        "בדוק את טקסט הביקורת המוגשת ותחזיר JSON בלבד.",
        """APPROVED אם: ביקורת לגיטימית על מוצר/שירות של בית עסק
FLAGGED אם: לשון פוגענית קלה, תוכן לא ברור, ספאם קל
REJECTED אם: לשון גסה/מבזה, פרסומת, מידע אישי, גזענות, תרמית""",
    ),
    "review_reply": (
        f"אתה מודרטור לאתר מהמקור — {SITE_ROLE}.",
        "בדוק את התגובה הפומבית שבעלת בית עסק כתבה לביקורת של לקוחה, ותחזיר JSON בלבד.",
        """APPROVED אם: תשובה עניינית או מנומסת ללקוחה, גם כשהיא חולקת על הביקורת. מותר לבית העסק לציין את פרטי הקשר שלו עצמו (טלפון, אתר) ולהזמין את הלקוחה לחזור או לנסות מוצר
FLAGGED אם: טון עוקצני או מתגונן, תוכן לא ברור, פרסום שאינו קשור לביקורת
REJECTED אם: עלבון או השפלה של הלקוחה, איום, חשיפת פרטים אישיים של הלקוחה (שם מלא, טלפון, כתובת), לשון גסה, גזענות""",
    ),
}


def _moderate_text(body: str | None, kind: str) -> str | None:
    if not body:
        return "APPROVED"
    client = _get_ai_client()
    if client is None:
        log.info("[reviews] no AI client — skipping moderation (fail-open)")
        report_fail_open(kind, "no_client")
        return None
    who, task, rules = _MODERATION_SUBJECTS[kind]
    # MEH-2350: the review text is tagged data in the user turn, never
    # part of the instructions.
    data_rule, user_content = wrap_submission(kind, {"טקסט": body})
    system = f"""{who}
{task}

{data_rule}

החזר JSON בלבד (ללא ```json):
{{"status": "APPROVED" | "FLAGGED" | "REJECTED", "reason": "..."}}

{rules}"""
    truncated = False
    try:
        msg = client.messages.create(
            **ai_fast_request_kwargs(json_schema=REVIEW_VERDICT_SCHEMA),
            # MEH-2335 eval: Haiku 5.5 spends 70-120 output tokens on this
            # JSON (the Hebrew "reason" is unbounded), so a 130 cap truncated
            # 6/15 cases mid-string → parse error → fail-open APPROVED, incl.
            # spam / personal info / rude. 300 leaves ~2.5x headroom; only
            # tokens actually generated are billed.
            max_tokens=300,
            system=system,
            messages=[{"role": "user", "content": user_content}],
        )
        # MEH-2335: a Haiku 5.5 safety-classifier decline (stop_reason
        # "refusal", no text) is a signal about the content, not an infra
        # failure — don't let it fall through to the fail-open.
        if getattr(msg, "stop_reason", None) == "refusal":
            log.warning("[reviews] model refused → FLAGGED")
            return "FLAGGED"
        # Truncated JSON will not parse and falls through to fail-open;
        # remembered so the report names the cause (MEH-2352).
        truncated = getattr(msg, "stop_reason", None) == "max_tokens"
        raw = next(
            (b.text for b in msg.content if getattr(b, "type", None) == "text"), ""
        )
        # Same fence/prose tolerance as the experience/recipe moderators — a
        # bare json.loads() failed open on ```json-wrapped verdicts (MEH-2335).
        data = _parse_response_text(raw)
        # Upper-cased like the experience/recipe moderators: a lowercase
        # "rejected" must not fall through to the fail-open.
        # MEH-2390: valid JSON that is not an object has no status either.
        status = str(data.get("status", "")).upper() if isinstance(data, dict) else ""
        if status in {"APPROVED", "FLAGGED", "REJECTED"}:
            return status
        report_fail_open(kind, "truncated" if truncated else "bad_status")
        return None
    except Exception as exc:
        log.warning("[reviews] moderation call failed: %s — fail-open", exc)
        report_fail_open(kind, classify_failure(exc, truncated=truncated))
        return None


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


def _shares_category(db: Session, owner_producer_id: UUID, producer_id: UUID) -> bool:
    """MEH-2076: True when the two producers' category sets intersect.

    One EXISTS-shaped query over the M2M table (self-join on category_id),
    so a shared SECONDARY category counts — the check is intersection, not
    primary-only.
    """
    mine = aliased(ProducerCategory)
    theirs = aliased(ProducerCategory)
    return (
        db.query(mine.category_id)
        .join(theirs, theirs.category_id == mine.category_id)
        .filter(
            mine.producer_id == owner_producer_id,
            theirs.producer_id == producer_id,
        )
        .first()
        is not None
    )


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


class _ReviewText(Protocol):
    """What a review write needs from its caller: the route's
    ReviewCreateNested or a rescue bag rating (MEH-4242)."""

    @property
    def stars(self) -> int: ...

    @property
    def body(self) -> str | None: ...


def _apply_review_edit(
    db: Session,
    review: ProducerReview,
    data: _ReviewText,
    ai_status: str | None,
) -> None:
    """Write an author edit onto an existing row (both upsert paths).

    MEH-2381: an edit that changes body or stars on a hidden review stamps
    edited_after_hidden_at, so the admin sees the text she hid has changed.
    The row is re-read under FOR UPDATE first: the moderation call sits
    between the first read and this write, and a hide or unhide committed in
    that window must be the is_hidden this compares against. Compared before
    the assignment; an unchanged re-save does not stamp.
    """
    # The re-read discards unflushed changes on `review`: nothing may be
    # assigned to it before this line. MEH-2409: a query, not db.refresh — an
    # admin may delete the row inside the same window, and refresh raises
    # InvalidRequestError (500) on a vanished row where this returns None.
    locked = (
        db.query(ProducerReview)
        .filter(ProducerReview.id == review.id)
        .populate_existing()
        .with_for_update()
        .first()
    )
    if locked is None:
        raise HTTPException(status_code=404, detail="ביקורת לא נמצאה")
    if review.is_hidden and (review.body != data.body or review.stars != data.stars):
        review.edited_after_hidden_at = utc_now()  # type: ignore[assignment]
    review.stars = data.stars  # type: ignore[assignment]
    review.body = data.body  # type: ignore[assignment]
    review.ai_moderation_status = ai_status  # type: ignore[assignment]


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


def _check_reviewable(db: Session, producer_id: UUID, user: User) -> None:
    """Guards 1, 1b, 2 and 2b of create_review_nested (MEH-4242: also run
    before a rescue bag rating becomes a business review)."""
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    # MEH-2513: a business that is not live (suspended, rejected, draft,
    # pending) takes no new reviews — same 404 as a missing one, since its
    # public page is a 404 too.
    if not producer or producer.status != "approved":
        raise business_not_found()
    # MEH-2465: a review is about a business; an organizer is not one (ADR-036).
    if producer.kind != "producer":
        raise HTTPException(status_code=409, detail="אי אפשר לכתוב ביקורת על מארגן")

    # Guard: owner cannot review themselves
    if user.producer_id is not None and str(user.producer_id) == str(producer_id):
        raise HTTPException(
            status_code=403,
            detail="אי אפשר לכתוב ביקורת על בית עסק בבעלות החשבון הזה",
        )

    # Guard 2b (MEH-2076): a business owner cannot review a DIRECT competitor —
    # any business whose category set intersects hers. Policy (Sapir 14/08):
    # same-category only; cross-category reviews stay allowed, because the
    # bakery owner really does buy the cheese ("magazine, not marketplace").
    # Sits BEFORE the contact gate on purpose: it must hold no matter how the
    # reviewer got past that gate — a click today, a signed invite link once
    # MEH-1428 lands — so it cannot be attached to either of those paths.
    # MEH-4900: a staff member is of the business as its owner is. The terms
    # (11.2) say a review by someone with an interest in it is not published.
    employer = works_at(db, user)
    if employer is not None and str(employer) == str(producer_id):
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "review_own_workplace", "אי אפשר לכתוב ביקורת על בית עסק שעובדים בו"
            ),
        )
    if any(
        _shares_category(db, mine, producer_id)  # type: ignore[arg-type]
        for mine in (user.producer_id, employer)
        if mine is not None
    ):
        raise HTTPException(
            status_code=403,
            detail="אי אפשר להשאיר ביקורת לבית עסק מאותה קטגוריה. כך אנחנו שומרות על הוגנות.",
        )


def _own_review(db: Session, producer_id: UUID, user: User) -> ProducerReview | None:
    return (
        db.query(ProducerReview)
        .filter(
            ProducerReview.producer_id == producer_id,
            ProducerReview.user_id == user.id,
        )
        .first()
    )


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


@dataclass(frozen=True)
class _ReviewTarget:
    """Who reviews which business, and how she proved contact."""

    producer_id: UUID
    user: User
    source: str
    # MEH-4242: False for a bag rating — a row that won the race is hers
    # already, and a bag rating never overwrites her review.
    edit_on_race: bool = True


@dataclass(frozen=True)
class _BagRating:
    stars: int
    body: str | None


class _AlreadyReviewed(Exception):
    """Her review landed between the check and the insert (edit_on_race=False)."""


@dataclass(frozen=True)
class BagReviewTaken:
    """What of a bag rating became public. The caller keeps the rest with the
    bag, so nothing is lost and nothing is kept twice."""

    comment: bool = False
    photo: bool = False


def _save_review(
    db: Session,
    background_tasks: BackgroundTasks,
    target: _ReviewTarget,
    text: _ReviewText,
    existing_review: ProducerReview | None,
) -> ProducerReview:
    """The one writer of producer_reviews (MEH-4242): moderation, the
    create-or-edit with its unique-pair race, the aggregates, the owner mail.
    Every route that rates a business goes through here."""
    producer_id, user, source = target.producer_id, target.user, target.source
    # Haiku moderation (fail-open). MEH-2349: the verdict is kept on the row.
    ai_status = _ai_status_for_write(text.body, existing_review)

    is_new_review = existing_review is None
    if existing_review:
        _apply_review_edit(db, existing_review, text, ai_status)
        # MEH-2348: an edit never touches is_hidden. Only the admin hide
        # endpoint sets it, so hidden ⇒ admin-hidden, and only an admin may
        # undo it (PUT /admin/reviews/{id}/unhide). If is_hidden ever gains a
        # second writer (e.g. AI auto-hide, MEH-2349 option ב), that premise
        # dies and this needs a "hidden by whom" column.
        db.commit()
        review = existing_review
    else:
        review = ProducerReview(
            producer_id=producer_id,
            user_id=user.id,
            stars=text.stars,
            body=text.body,
            # MEH-1428: records HOW the gate was passed, set once at creation.
            # An edit never rewrites it — the first proof is the one on record.
            source=source,
            ai_moderation_status=ai_status,
        )
        db.add(review)
        try:
            db.commit()
            db.refresh(review)
        except IntegrityError:
            db.rollback()
            review = (
                db.query(ProducerReview)  # type: ignore[assignment]
                .filter(
                    ProducerReview.producer_id == producer_id,
                    ProducerReview.user_id == user.id,
                )
                .first()
            )
            if review is None:
                # Not the unique-pair race this branch exists for (that row
                # would be here) — don't mask a different integrity error.
                raise
            if not target.edit_on_race:
                raise _AlreadyReviewed from None
            _apply_review_edit(db, review, text, ai_status)
            db.commit()
            is_new_review = False  # the racing request already announced it

    _recompute_producer_rating(producer_id, db)
    _queue_new_review_mail(
        db, background_tasks, producer_id, text.stars, is_new_review, reviewer=user
    )
    return review


# MEH-4242: ReviewCreate.body min_length (schemas/reviews.py).
_MIN_BODY = 10


def bag_review_goes_public(db: Session, producer_id: UUID, user: User) -> bool:
    """Whether rating a bag of this business writes her public review. The bag
    page asks before it shows the form, so the form says «on the business
    page» only where that will happen."""
    try:
        _check_reviewable(db, producer_id, user)
    except HTTPException:
        return False
    return _own_review(db, producer_id, user) is None


def review_from_rescue_bag(
    db: Session,
    background_tasks: BackgroundTasks,
    producer_id: UUID,
    user: User,
    bag: RescueReviewCreate,
) -> BagReviewTaken:
    """MEH-4242: a collected rescue bag rates the business, through the same
    writer as every other review. Before, the bag rating lived only in
    rescue_reviews and never reached the business rating, and its comment was
    never moderated.

    Skipped, without an error, where the business review form would refuse
    her (guards 1–2b: a business that is not live, her own, a competitor's)
    and where she already reviewed this business — a bag rating does not
    overwrite what she wrote (Google, Wolt: one review per person per place).
    The bag chips are saved by the caller either way. A comment the moderator
    rejects is the 422 of the review form, raised before anything is written,
    and so is the 403 of a photo that did not go through /upload/review-photo.

    A comment shorter than the form's 10 characters does not go public: the
    review is stars only.
    """
    # Told «this stays with us», then her earlier review went: still private.
    if not (bag.public and bag_review_goes_public(db, producer_id, user)):
        return BagReviewTaken()
    photos = [bag.photo_url] if bag.photo_url else []
    review_photos.check_photos(db, None, user, photos)
    body = sanitize_text(bag.comment, max_length=500) if bag.comment else None
    if body is not None and len(body.strip()) < _MIN_BODY:
        body = None  # the review form's minimum; the bag keeps the text
    # The bag was handed over, so the proof of contact is an order.
    target = _ReviewTarget(
        producer_id=producer_id, user=user, source="order", edit_on_race=False
    )
    try:
        review = _save_review(
            db, background_tasks, target, _BagRating(bag.rating, body), None
        )
    except _AlreadyReviewed:
        return BagReviewTaken()
    if photos:
        review_photos.sync_photos(db, review, user, photos)
        db.commit()
    return BagReviewTaken(comment=body is not None, photo=bool(photos))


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


def _producer_page_path(producer: Producer) -> str:
    base = f"/p/{producer.slug}" if producer.slug else f"/producer/{producer.id}"
    return f"{base}#reviews"


def _queue_new_review_mail(  # noqa: PLR0913 — +reviewer, the MEH-2952 cause
    db: Session,
    background_tasks: BackgroundTasks,
    producer_id: UUID,
    stars: int,
    is_new: bool,
    reviewer: User | None = None,
) -> None:
    """MEH-2602: a new review mails the owner (an edit does not).

    MEH-2952: the send is caused by the business AND by the reviewer — a test
    row on either side drops it."""
    if not is_new:
        return
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    # Notifications audit 10/12: the owner can stop «customer_activity».
    if producer is None or owner_email_prefs.has_stopped(
        producer, owner_email_prefs.CUSTOMER_ACTIVITY
    ):
        return
    owner = owner_account(db, producer_id)
    if producer and owner and owner.email:
        background_tasks.add_task(
            notify_owner_new_review,
            owner.email,  # type: ignore[arg-type]
            producer.name,  # type: ignore[arg-type]
            stars,
            _producer_page_path(producer),
            test_cause=bool(
                producer.is_test or (reviewer is not None and reviewer.is_test)
            ),
            producer_id=producer.id,
        )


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


def apply_review_reply(
    db: Session,
    user: User,
    review: ProducerReview,
    data: ReviewReplyUpdate,
    background_tasks: BackgroundTasks,
) -> None:
    """Set, edit or clear the reply on a review the caller's business owns;
    commits. Shared with the owner MCP tool (services/mcp_owner_reviews.py):
    the AI check before the write, and the reviewer's email on a first
    reply."""
    # MEH-3259: AI check before any write — REJECTED is a 422 and the
    # stored reply stays as it was.
    verdict = _reply_ai_status(data.reply, review) if data.reply else None
    # Read again under a lock, after the check: an answer another window saved
    # since this one was opened is kept, or refused with 409 (`seen`).
    db.refresh(review, with_for_update={"of": ProducerReview})
    if (merge_whole(data, {"reply": review.reply}).reply or "") != data.reply:
        db.rollback()  # this window changed nothing: the newer answer stays
        return
    # reply_at outlives a cleared reply, so a reply cleared and written again
    # does not mail the reviewer a second time (MEH-4900).
    first_reply = bool(data.reply) and review.reply_at is None
    if data.reply:
        review.reply_ai_moderation_status = verdict  # type: ignore[assignment]
        review.reply = data.reply  # type: ignore[assignment]
        review.reply_at = utc_now()  # type: ignore[assignment]
    else:
        review.reply = None  # type: ignore[assignment]  # empty/blank → clear
        review.reply_ai_moderation_status = None  # type: ignore[assignment]
    db.commit()

    # MEH-2602: the reviewer hears about the first answer, not each edit of it.
    if first_reply:
        reviewer = db.query(User).filter(User.id == review.user_id).first()
        producer = db.query(Producer).filter(Producer.id == review.producer_id).first()
        if reviewer and reviewer.email and producer:
            background_tasks.add_task(
                notify_reviewer_reply,
                reviewer.email,  # type: ignore[arg-type]
                producer.name,  # type: ignore[arg-type]
                _producer_page_path(producer),
                # MEH-2952: caused by the business that replied, by the
                # account that wrote the reply.
                test_cause=bool(producer.is_test or user.is_test),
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
