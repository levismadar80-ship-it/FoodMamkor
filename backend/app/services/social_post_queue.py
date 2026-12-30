"""
Module:   social_post_queue
Purpose:  Queue the post on Mehamakor's own Instagram and Facebook that
          introduces a newly approved business which agreed to it (MEH-3327),
          and cancel it when the business leaves the site.
          One post a day at the most, at 12:00 Israel time, on the first free
          day from tomorrow (Sapir 09/12). Sapir approves a queued row on
          /admin/social-posts and services/social_publisher.py publishes it
          through Meta at its slot (Sapir 16/12). Also the morning-digest line
          for today's unapproved post, and moving an overdue post on.
Touches:  social_posts (insert, queued → cancelled, scheduled_for moved).
Does NOT: publish or call Meta. Queueing and cancelling never commit (the
          caller commits); slide_overdue, a job step, commits itself.
Related:  backend/app/models/social_posts.py · backend/app/services/social_consent.py
          · backend/app/services/booking_cancellations.py (delist_business)
          · docs/STATE_MACHINES.md «Social post».
History:  MEH-3327 (creation, 10/12/2026).
"""

from __future__ import annotations

import logging
import re
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import cast, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.types import Date

from app.models import Producer
from app.models.social_posts import SocialPost
from app.market import MARKET
from app.services.business_owner import owner_account
from app.services.business_identity import instagram_key
from app.services.hebrew_calendar import is_rest_day
from app.services import business_photos
from app.services.image_ownership import fixed_upload_pid
from app.services.kashrut_claim_words import strip_kashrut_claims  # MEH-2572
from app.utils.clock import ISRAEL_TZ, israel_today
from app.models.utc_datetime import as_utc

log = logging.getLogger(__name__)

POST_HOUR = time(12, 0)
# A business that has one of these gets no new post. Skipped = Sapir said no;
# failed = both channels were tried. Only a cancelled post (the business left
# the site or withdrew consent) makes room for a new one.
_BLOCKING = ("queued", "published", "skipped", "failed")
# How far ahead to look for a free day before giving up (a backlog this long
# means something is wrong — the admin list shows it).
MAX_DAYS_AHEAD = 60
IMAGE_URL_MAX = 500  # social_posts.image_url is String(500)

# Instagram's tallest feed ratio, 4:5 at 1080×1350, as a JPEG (Meta's
# content-publishing API accepts JPEG only). Cloudinary crops around the
# subject (g_auto). The same placement image_mirror.py uses.
_CLOUDINARY_MARK = "/image/upload/"
_POST_TRANSFORM = "c_fill,g_auto,w_1080,h_1350,f_jpg,q_90/"
# Instagram's own rule for a username.
_HANDLE = re.compile(r"[a-z0-9._]{1,30}")
# The zone the one-a-day unique index is built on (models/social_posts.py),
# literally: the read must group days exactly as the index does.
_INDEX_TZ = (
    "Asia/Jerusalem"  # guard-ok: must equal the index expression in the migration
)
_IG_HOSTS = ("instagram.com/", "www.instagram.com/", "m.instagram.com/")


def page_address(producer: Producer) -> str:
    """The business page as the caption shows it, without a scheme: the
    production host on every environment (the post is only ever published
    from production). An organizer's page lives under /organizers/ (MEH-2461).
    """
    return f"{MARKET.site_domain}{page_path(producer)}"


def page_path(producer: Producer) -> str:
    """The business page path: /<slug>, or /organizers/<slug> (MEH-2461)."""
    prefix = "/organizers" if producer.kind == "organizer" else ""
    return f"{prefix}/{producer.slug}"


def build_caption(producer: Producer) -> str:
    """Copy 3 of MEH-3324 as Sapir amended it on 10/12 (the page address on
    its own line instead of «בקישור בביו»). MEH-4467, 24/12: the last line no
    longer promises products, which a workshop host has none of. No short
    description → that line is left out; no city → the name stands alone.
    skip_reason guarantees a slug before a post is queued."""
    name = (producer.name or "").strip()
    city = (producer.city or "").strip()
    head = (
        f"בית עסק חדש במהמקור: {name}, {city}"
        if city
        else f"בית עסק חדש במהמקור: {name}"
    )
    lines = [head]
    # MEH-2572: a post stays up after a certificate ends, so it never says it.
    typed: str | None = producer.short_description  # type: ignore[assignment]
    short = (strip_kashrut_claims(typed) or "").strip()
    if short:
        lines.append(short)
    lines.append("העמוד המלא, עם כל הפרטים ודרכי הקשר:")
    lines.append(page_address(producer))
    lines.append("#מהמקור")
    return "\n".join(lines)


def post_image_url(producer: Producer) -> str | None:
    """The business's main photo, cropped for the feed. None when it has no
    photo (approval requires one, MEH-799, but a later edit can remove it)."""
    stored: list[str] = list(producer.images or [])
    images = [u for u in stored if u and str(u).strip()]
    if not images:
        return None
    url = str(images[0]).strip()
    # Only an upload to our own Cloudinary can be turned into the 4:5 JPEG Meta
    # takes, and stays the photo Sapir approved (MEH-4899); anything else
    # (another host or cloud, a fetch URL) counts as no photo.
    if fixed_upload_pid(url) is None:
        return None
    ours = business_photos.copy_url(url, "post.jpg")  # MEH-4225
    if ours is not None:
        return ours
    head, tail = url.split(_CLOUDINARY_MARK, 1)
    url = head + _CLOUDINARY_MARK + _POST_TRANSFORM + tail
    if len(url) > IMAGE_URL_MAX:
        return None
    return url


def collaborator_handle(producer: Producer) -> str | None:
    """The business's Instagram handle, for the Collab invite — bare, no @.
    None when the stored value is not a plain handle (a post URL, a
    Linktree)."""
    stored: str | None = producer.instagram  # type: ignore[assignment]
    raw = (stored or "").strip().lower()
    bare = re.sub(r"^https?://", "", raw).split("?", 1)[0].strip("/")
    if "/" in bare and not bare.startswith(_IG_HOSTS):
        return None  # a link to another site (a Linktree), not a handle
    key = instagram_key(stored)
    if not key or not _HANDLE.fullmatch(key):
        return None
    return key


def _noon_slot(day: date) -> datetime:
    return datetime.combine(day, POST_HOUR, tzinfo=ISRAEL_TZ)


def _taken_days(db: Session, start: date) -> set[date]:
    local_day = _local_day()
    rows = (
        db.query(local_day)
        .filter(
            SocialPost.status.in_(("queued", "published")),
            local_day >= start,
        )
        .all()
    )
    return {r[0] for r in rows}


def owned_by_test(db: Session, producer: Producer) -> bool:
    if producer.is_test:
        return True
    owner = owner_account(db, producer.id)
    return bool(owner and owner.is_test)


def _has_live_post(db: Session, producer: Producer) -> bool:
    return (
        db.query(SocialPost.id)
        .filter(
            SocialPost.producer_id == producer.id,
            SocialPost.status.in_(_BLOCKING),
        )
        .first()
        is not None
    )


def skip_reason(db: Session, producer: Producer) -> str | None:
    """Why this business gets no queued post right now, or None. Checked in
    order, the cheap ones first."""
    checks = (
        ("no consent", lambda: producer.social_consent_at is None),
        (f"status {producer.status}", lambda: producer.status != "approved"),
        ("no page address", lambda: not producer.slug),
        ("test business", lambda: owned_by_test(db, producer)),
        ("already has a post", lambda: _has_live_post(db, producer)),
        ("no photo", lambda: post_image_url(producer) is None),
    )
    return next((reason for reason, failed in checks if failed()), None)


def queue_for_producer(db: Session, producer: Producer) -> SocialPost | None:
    """Queue the post if the business qualifies; return the row, or None.

    Each attempt runs in a savepoint, so a day another request took a moment
    ago (the one-a-day unique index) moves the post to the next day without
    touching the caller's transaction. The caller commits.

    The business row is locked first and read again (MEH-3326 left this to
    chunk C): turning consent off locks the same row and cancels the queued
    post, so without the lock an approval that read the consent a moment
    before could queue a post right after the cancel."""
    if producer.id is None:
        return None
    db.flush()  # the caller's pending change (consent on) must survive the re-read
    producer = (
        db.query(Producer)
        .filter(Producer.id == producer.id)
        .with_for_update()
        .populate_existing()
        .one()
    )
    reason = skip_reason(db, producer)
    if reason:
        log.info("[SOCIAL] no post queued for %s: %s", producer.id, reason)
        return None
    first = israel_today() + timedelta(days=1)
    taken = _taken_days(db, first)
    day = first
    for _ in range(MAX_DAYS_AHEAD):
        # Shabbat and festivals are skipped (Sapir 10/12): part of the
        # audience and of the businesses keep them.
        if day in taken or is_rest_day(day):
            day += timedelta(days=1)
            continue
        row = SocialPost(
            producer_id=producer.id,
            status="queued",
            scheduled_for=_noon_slot(day),
            image_url=post_image_url(producer),
            caption=build_caption(producer),
            consent_at=producer.social_consent_at,
            collaborator=collaborator_handle(producer),
        )
        try:
            with db.begin_nested():
                db.add(row)
                db.flush()
        except IntegrityError:
            # Another request took this day, or queued this business, between
            # the read and the insert. Re-check the business, then move on.
            if skip_reason(db, producer):
                return None
            day += timedelta(days=1)
            continue
        log.info("[SOCIAL] post queued for %s on %s", producer.id, day.isoformat())
        return row
    log.warning("[SOCIAL] no free day in %s days for %s", MAX_DAYS_AHEAD, producer.id)
    return None


def cancel_queued(db: Session, producer_id: object) -> int:
    """queued → cancelled for one business. A published post is history and
    is never touched. The caller commits."""
    if producer_id is None:
        return 0
    # Business row first, the same order as queue_for_producer and the
    # consent toggle: a queue racing this cancel waits, then reads the
    # committed status. key_share (FOR NO KEY UPDATE): a sign-up holds its event
    # and writes a billing row that points at this business; a full lock here and
    # the event lock after it (booking_cancellations) would wait for each other.
    # Only the id is selected, so the caller's unflushed
    # change on the row (status inactive) is left alone.
    db.query(Producer.id).filter(Producer.id == producer_id).with_for_update(
        key_share=True
    ).first()
    return int(
        db.query(SocialPost)
        .filter(SocialPost.producer_id == producer_id, SocialPost.status == "queued")
        .update({SocialPost.status: "cancelled"}, synchronize_session=False)
    )


def queue_social_post_after_commit(db: Session, producer_id: object) -> None:
    """For a route whose own change is already committed (approval, un-pause,
    an owner invite that published the page, a business no longer a test):
    queue and commit, and never let a failure here turn its 200 into a 500.
    Takes the id, read before the call, so nothing here re-reads an expired
    row outside the try."""
    try:
        producer = db.query(Producer).filter(Producer.id == producer_id).first()
        if producer is not None and queue_for_producer(db, producer) is not None:
            db.commit()
    except Exception:  # noqa: BLE001 — fail-open, logged with the trace
        db.rollback()
        log.exception("[SOCIAL] queueing the post failed for %s", producer_id)


def queue_in_savepoint(db: Session, producer: Producer) -> None:
    """For a caller inside its own transaction (claim, the consent toggles):
    a failure rolls back only the queue step, never the caller's change."""
    pid = producer.id
    try:
        with db.begin_nested():
            queue_for_producer(db, producer)
    except Exception:  # noqa: BLE001 — fail-open, logged with the trace
        log.exception("[SOCIAL] queueing the post failed for %s", pid)


def israel_date_of(now: datetime | None) -> date:
    """Israel calendar day of a tz-naive UTC `now` (the jobs' shape), or today."""
    if now is None:
        return israel_today()
    aware = as_utc(now)
    return aware.astimezone(ISRAEL_TZ).date()


def _local_day() -> Any:
    return cast(func.timezone(_INDEX_TZ, SocialPost.scheduled_for), Date)


def slide_overdue(db: Session, *, today: date | None = None) -> int:
    """A queued post whose day passed unpublished (not approved, or the
    publisher could not run) moves to the next free day from today, skipping Shabbat and festivals (Sapir 16/12: nothing
    publishes on its own; an unanswered post waits). Commits; fail-open for
    each row. Returns how many moved."""
    today = today or israel_today()
    # A claimed row is the publisher's; a locked one is being approved or
    # recorded right now (fresh reviewer, 16/12).
    rows = (
        db.query(SocialPost)
        .filter(
            SocialPost.status == "queued",
            SocialPost.publish_started_at.is_(None),
            _local_day() < today,
        )
        .order_by(SocialPost.scheduled_for)
        .with_for_update(skip_locked=True)
        .all()
    )
    moved = 0
    for row in rows:
        taken = _taken_days(db, today)
        day = today
        for _ in range(MAX_DAYS_AHEAD):
            if day in taken or is_rest_day(day):
                day += timedelta(days=1)
                continue
            try:
                with db.begin_nested():
                    row.scheduled_for = _noon_slot(day)  # type: ignore[assignment]
                    db.flush()
            except IntegrityError:
                day += timedelta(days=1)
                continue
            moved += 1
            log.info("[SOCIAL] post %s moved to %s", row.id, day.isoformat())
            break
        else:
            log.warning(
                "[SOCIAL] no free day in %s days for post %s", MAX_DAYS_AHEAD, row.id
            )
    db.commit()
    return moved


def todays_post_lines(db: Session, *, today: date | None = None) -> list[str]:
    """Lines for the admin's morning digest: today's queued post that she has
    not approved yet (MEH-3327, Sapir 16/12 — an event, not a Claude
    scheduled task). An approved one needs nothing from her, unless the
    publisher is off (no META_PUBLISH_TOKEN, or not production): then it
    would never go out, and the line says so."""
    today = today or israel_today()
    rows = (
        db.query(SocialPost, Producer.name)
        .join(Producer, Producer.id == SocialPost.producer_id)
        .filter(SocialPost.status == "queued", _local_day() == today)
        .all()
    )
    if not rows:
        return []
    from app.config import settings
    from app.services.auth_notifications import _sanitize_wa_param
    from app.services.social_publisher import is_enabled

    link = f"{settings.frontend_url.rstrip('/')}/admin/social-posts"
    publisher_on = is_enabled()
    lines = []
    for row, name in rows:
        biz = _sanitize_wa_param(str(name)) or "בית עסק"
        if row.approved_at is None:
            lines.append(
                f"פוסט על {biz} מתוזמן להיום ב-12:00 ועוד לא אושר. "
                f"לאישור, עם התמונה והטקסט: {link}"
            )
        elif not publisher_on:
            lines.append(
                f"פוסט על {biz} אושר להיום, אבל הפרסום האוטומטי כבוי "
                f"(חסר הטוקן של Meta), אז הוא לא יעלה: {link}"
            )
    return lines


def owner_mail_args(
    db: Session, row: SocialPost, producer: Producer
) -> tuple[str, str, str | None, str | None, str, bool] | None:
    """Arguments for content_notifications.notify_owner_brand_post once a post
    is live (Sapir 10/12), the last one test_cause, or None when there is
    nobody to tell. Shared by the admin outcome route and the publisher."""
    owner = owner_account(db, producer.id)
    if owner is None or not owner.email or not producer.slug:
        return None
    return (
        str(owner.email),
        str(producer.name),
        row.post_url,  # type: ignore[return-value]
        row.collaborator,
        page_path(producer),
        bool(producer.is_test or owner.is_test),
    )
