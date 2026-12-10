"""
Module:   social_post_queue
Purpose:  Queue the post on Mehamakor's own Instagram and Facebook that
          introduces a newly approved business which agreed to it (MEH-3327),
          and cancel it when the business leaves the site.
          One post a day at the most, at 12:00 Israel time, on the first free
          day from tomorrow (Sapir 09/12). The site only queues: Claude
          publishes a queued row through Metricool (or the Meta Graph API when
          Metricool's monthly quota is spent) after Sapir's «כן», and records
          the outcome through the admin routes in routers/admin_social_posts.py.
Touches:  social_posts (insert, queued → cancelled).
Does NOT: publish, call Metricool or Meta, or commit — the caller commits.
Related:  backend/app/models/social_posts.py · backend/app/services/social_consent.py
          · backend/app/services/booking_cancellations.py (delist_business)
          · docs/STATE_MACHINES.md «Social post».
History:  MEH-3327 (creation, 10/12/2026).
"""

from __future__ import annotations

import logging
import re
from datetime import date, datetime, time, timedelta

from sqlalchemy import cast, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.types import Date

from app.models import Producer, User
from app.models.social_posts import SocialPost
from app.services.business_identity import instagram_key
from app.utils.clock import ISRAEL_TZ, israel_today

log = logging.getLogger(__name__)

POST_HOUR = time(12, 0)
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
_IG_HOSTS = ("instagram.com/", "www.instagram.com/", "m.instagram.com/")


def build_caption(producer: Producer) -> str:
    """Copy 3 of MEH-3324, word for word. No short description → that line
    is left out; no city → the name stands alone."""
    name = (producer.name or "").strip()
    city = (producer.city or "").strip()
    head = (
        f"בית עסק חדש במהמקור: {name}, {city}"
        if city
        else f"בית עסק חדש במהמקור: {name}"
    )
    lines = [head]
    short = (producer.short_description or "").strip()
    if short:
        lines.append(short)
    lines.append("העמוד המלא, עם המוצרים ודרכי ההזמנה, בקישור בביו")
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
    if _CLOUDINARY_MARK in url:
        url = url.replace(_CLOUDINARY_MARK, _CLOUDINARY_MARK + _POST_TRANSFORM, 1)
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
    local_day = cast(func.timezone(ISRAEL_TZ.key, SocialPost.scheduled_for), Date)
    rows = (
        db.query(local_day)
        .filter(
            SocialPost.status.in_(("queued", "published")),
            local_day >= start,
        )
        .all()
    )
    return {r[0] for r in rows}


def _owned_by_test(db: Session, producer: Producer) -> bool:
    if producer.is_test:
        return True
    owner = db.query(User.is_test).filter(User.producer_id == producer.id).first()
    return bool(owner and owner[0])


def _has_live_post(db: Session, producer: Producer) -> bool:
    return (
        db.query(SocialPost.id)
        .filter(
            SocialPost.producer_id == producer.id,
            SocialPost.status.in_(("queued", "published")),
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
        ("test business", lambda: _owned_by_test(db, producer)),
        ("already queued or published", lambda: _has_live_post(db, producer)),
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
        if day in taken:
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
    return int(
        db.query(SocialPost)
        .filter(SocialPost.producer_id == producer_id, SocialPost.status == "queued")
        .update({SocialPost.status: "cancelled"}, synchronize_session=False)
    )


def queue_social_post_after_commit(db: Session, producer: Producer) -> None:
    """For a route whose own change is already committed (approval, un-pause):
    queue and commit, and never let a failure here turn its 200 into a 500."""
    try:
        if queue_for_producer(db, producer) is not None:
            db.commit()
    except Exception:  # noqa: BLE001 — fail-open, logged with the trace
        db.rollback()
        log.exception("[SOCIAL] queueing the post failed for %s", producer.id)
