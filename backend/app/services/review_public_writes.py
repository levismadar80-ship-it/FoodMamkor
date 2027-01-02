# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   review_public_writes
Purpose:  Save an owner's reply to a review, and a review that came from a surprise bag.
Does NOT: hold a route; routers/reviews.py does.
Related:  backend/app/routers/reviews.py.
History:  Moved out of routers/reviews.py, unchanged, because other files use it too (MEH-4467).
"""

import logging
from dataclasses import dataclass
from typing import Any, Protocol
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.api_errors import api_error_detail
from app.config import ai_fast_request_kwargs
from app.models import Producer, ProducerCategory, ProducerReview, User
from app.schemas.rescue import RescueReviewCreate
from app.schemas.schemas import ReviewReplyUpdate
from app.services import owner_email_prefs, review_photos
from app.services.ai_client import FAST_MAX_RETRIES, FAST_TIMEOUT_S, build_client
from app.services.business_owner import owner_account
from app.services.edit_conflict import merge_whole
from app.services.content_notifications import (
    notify_owner_new_review,
    notify_reviewer_reply,
)
from app.services.experience_moderation import _parse_response_text
from app.services.moderation_fail_open import classify_failure, report_fail_open
from app.services.moderation_prompt import SITE_ROLE, wrap_submission
from app.services.moderation_schemas import REVIEW_VERDICT_SCHEMA
from app.services.producer_queries import business_not_found
from app.services.review_conflicts import (
    recompute_producer_rating as _recompute_producer_rating,
)
from app.services.review_conflicts import works_at
from app.services.sanitization import sanitize_text
from app.utils.clock import utc_now

log = logging.getLogger(__name__)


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
            detail=api_error_detail(
                "review_content_guidelines",
                "תוכן הביקורת אינו עומד בהנחיות הקהילה שלנו",
            ),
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
            detail=api_error_detail(
                "review_reply_content_guidelines",
                "תוכן התגובה אינו עומד בהנחיות הקהילה שלנו. אפשר לנסח מחדש ולשלוח שוב.",
            ),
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
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("review_not_found", "ביקורת לא נמצאה"),
        )
    if review.is_hidden and (review.body != data.body or review.stars != data.stars):
        review.edited_after_hidden_at = utc_now()  # type: ignore[assignment]
    review.stars = data.stars  # type: ignore[assignment]
    review.body = data.body  # type: ignore[assignment]
    review.ai_moderation_status = ai_status  # type: ignore[assignment]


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
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "review_organizer_not_allowed", "אי אפשר לכתוב ביקורת על מארגן"
            ),
        )

    # Guard: owner cannot review themselves
    if user.producer_id is not None and str(user.producer_id) == str(producer_id):
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "review_own_business",
                "אי אפשר לכתוב ביקורת על בית עסק בבעלות החשבון הזה",
            ),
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
            detail=api_error_detail(
                "review_same_category_blocked",
                "אי אפשר להשאיר ביקורת לבית עסק מאותה קטגוריה. כך אנחנו שומרות על הוגנות.",
            ),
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
