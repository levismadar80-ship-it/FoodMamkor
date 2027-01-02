"""
Module:   social_publisher
Purpose:  Publish the approved brand post of the day (MEH-3327, Sapir 16/12:
          «כמו הגדולים: כפתור אישור ו-Meta»). A queued post that Sapir
          approved on /admin/social-posts goes out at its 12:00 slot to
          Mehamakor's Instagram (with a Collab invite to the business) and
          Facebook Page, through the Meta Graph API, the way Buffer or
          Metricool publish after an approval. Then the story approved with
          it, tagging the business (MEH-4467), once and never in its place.
Touches:  social_posts (queued → published | failed); Meta Graph API
          (graph.facebook.com); the owner mail and an admin mail on failure.
Does NOT: publish an unapproved post, publish twice, retry a failure (a failed
          post waits for Sapir), publish on Shabbat, a festival or a day
          other than the post's own, or run outside production or without
          META_PUBLISH_TOKEN. Queueing is services/social_post_queue.py.
          Never holds a row lock across a Meta call: a row is CLAIMED
          (publish_started_at, committed) and only then sent, so a crash
          mid-send never sends it twice; a claim that never finished is
          closed as failed «לא ידוע אם עלה» (fresh reviewer 16/12; the
          holiday_campaigns._claim_campaign shape).
Related:  app/routers/admin_social_posts.py (approve) · app/startup.py (the
          job) · docs/features/brand-posts.md · docs/STATE_MACHINES.md.
History:  MEH-3327 (creation, 16/12/2026); MEH-4467 (story, 29/12/2026).
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
import json
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.database import rollback_or_log
from app.market import MARKET
from app.models import Producer
from app.models.social_posts import STORY_TAG, SocialPost
from app.services.hebrew_calendar import is_rest_day
from app.services.rescue_emails import israel_date
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.whatsapp import GRAPH_BASE

log = logging.getLogger(__name__)

# Every 15 minutes 12:00–14:45 Israel, so a deploy over noon publishes a
# little late rather than not at all; each row is claimed before it is sent.
PUBLISH_CRON = "*/15 12-14 * * *"
PUBLISH_TZ = MARKET.time_zone
JOB_ID = "meh_3327_social_publish_noon"

# MEH-4467: the one Graph version of the backend, set in whatsapp.py.
GRAPH = GRAPH_BASE
# Not secrets: the ids of our own accounts (docs/ACCESS.md).
IG_USER_ID = "17841427777150370"  # @meha_makor
FB_PAGE_ID = "1088677131001002"  # «מהמקור»
_TIMEOUT = 30.0
# An image container is usually ready at once; Meta documents polling its
# status_code before media_publish.
_READY_POLLS = 6
_READY_WAIT_S = 5.0
# A claim older than this that is still queued never finished: the process
# died or the database refused the outcome. It may or may not be live.
STUCK_AFTER = timedelta(minutes=30)

# Admin-facing texts (row.error and the admin mail), Hebrew like the screen.
NO_ANSWER = "Meta לא ענתה"
UNKNOWN_OUTCOME = "לא ידוע אם הפוסט עלה. בדקו באינסטגרם לפני שמפרסמים שוב."
IMAGE_NOT_READY = "אינסטגרם לא סיים לעבד את התמונה"
FACEBOOK_PREFIX = "פייסבוק: "
STORY_PREFIX = "סטורי: "
STORY_UNKNOWN = "לא ידוע אם הסטורי עלה. בדקו באינסטגרם."
STORY_STALE = "בית העסק שינה את חשבון האינסטגרם או ביטל את ההסכמה אחרי האישור."


class PublishError(Exception):
    """Meta refused a step; the message is what Sapir reads on the row."""


@dataclass(frozen=True)
class Published:
    media_id: str
    permalink: str | None
    facebook_error: str | None


def is_enabled() -> bool:
    from app.services.outbound_guard import is_production

    return is_production() and bool(settings.meta_publish_token.strip())


def _auth(token: str) -> dict[str, str]:
    # A header, never a query parameter: httpx logs every request URL at
    # INFO, and Sentry keeps them in breadcrumbs (fresh reviewer, 16/12).
    return {"Authorization": f"Bearer {token}"}


def _call(
    method: str, path: str, token: str | None = None, **params: Any
) -> dict[str, Any]:
    try:
        r = httpx.request(
            method,
            f"{GRAPH}/{path}",
            params=params if method == "GET" else None,
            data=params if method != "GET" else None,
            headers=_auth(token or settings.meta_publish_token.strip()),
            timeout=_TIMEOUT,
        )
    except httpx.HTTPError as exc:
        raise PublishError(f"{NO_ANSWER} ({type(exc).__name__})") from None
    try:
        body = r.json()
    except ValueError:
        body = None
    step = path.split("/")[-1]
    if not isinstance(body, dict):
        raise PublishError(f"{step}: {r.status_code}")
    if r.status_code >= 400 or "error" in body:
        err = body.get("error") or {}
        # Only Meta's message is kept; the token never appears in it.
        raise PublishError(
            f"{step}: {err.get('message') or r.status_code} (code {err.get('code')})"
        )
    return body


def _id(body: dict[str, Any], step: str) -> str:
    value = body.get("id")
    if not value:
        raise PublishError(f"{step}: no id")
    return str(value)


def _wait_ready(container_id: str) -> None:
    for _ in range(_READY_POLLS):
        status = _call("GET", container_id, fields="status_code").get("status_code")
        if status == "FINISHED":
            return
        if status in ("ERROR", "EXPIRED"):
            raise PublishError(f"{IMAGE_NOT_READY} ({status})")
        time.sleep(_READY_WAIT_S)
    raise PublishError(IMAGE_NOT_READY)


def _publish_on_instagram(unknown: str, **params: Any) -> str:
    """Container, wait, media_publish; the media id. `unknown` is what the row
    says when Meta may have published before the connection dropped."""
    container = _id(_call("POST", f"{IG_USER_ID}/media", **params), "media")
    _wait_ready(container)
    try:
        return _id(
            _call("POST", f"{IG_USER_ID}/media_publish", creation_id=container),
            "media_publish",
        )
    except PublishError as exc:
        if NO_ANSWER in str(exc):
            raise PublishError(f"{exc}. {unknown}") from None
        raise


def publish_story(row: SocialPost) -> str | None:
    """The approved story, tagging the business where the image prints its
    @handle (MEH-4467). Called once, after the post is live and committed.
    Returns what went wrong, or None when the story is up; never raises. A
    story takes no caption and no Collab, only user_tags."""
    try:
        media_id = _publish_on_instagram(
            STORY_UNKNOWN,
            media_type="STORIES",
            image_url=row.story_image_url,
            user_tags=json.dumps([{"username": row.collaborator, **STORY_TAG}]),
        )
    except Exception as exc:  # noqa: BLE001 — the post is live; never raise now
        reason = str(exc) if isinstance(exc, PublishError) else type(exc).__name__
        log.warning("[SOCIAL] story of post %s failed: %s", row.id, reason)
        return f"{STORY_PREFIX}{reason}"[:2000]
    log.info("[SOCIAL] story of post %s published (%s)", row.id, media_id)
    return None


def publish_to_meta(row: SocialPost) -> Published:
    """Instagram first (the main channel, with the Collab invite), then the
    Facebook Page. Before media_publish nothing is live, so an error fails
    the post. From media_publish on nothing raises, except an unknown
    media_publish outcome: a Facebook problem is a note on a live post."""
    params: dict[str, Any] = {"image_url": row.image_url, "caption": row.caption}
    if row.collaborator:
        params["collaborators"] = json.dumps([row.collaborator])
    media_id = _publish_on_instagram(UNKNOWN_OUTCOME, **params)
    permalink: str | None = None
    try:
        permalink = _call("GET", media_id, fields="permalink").get("permalink")
    except Exception:  # noqa: BLE001 — the post is live; a link is a nicety
        log.warning("[SOCIAL] no permalink for %s", media_id)
    facebook_error = None
    try:
        page = _call("GET", FB_PAGE_ID, fields="access_token")
        page_token = str(page["access_token"])
        # Page Photos: `message` is deprecated, `caption` is the field.
        _call(
            "POST",
            f"{FB_PAGE_ID}/photos",
            token=page_token,
            url=row.image_url,
            caption=row.caption,
        )
    except Exception as exc:  # noqa: BLE001 — Instagram is live; never raise now
        facebook_error = f"{FACEBOOK_PREFIX}{exc}"[:2000]
    return Published(media_id, permalink, facebook_error)


def _due_post_ids(db: Session, now: datetime) -> list[Any]:
    """Approved, unclaimed, queued posts whose slot is today and has come.
    Never on Shabbat or a festival, never a day late: an overdue post is
    moved by slide_overdue, not sent beside today's."""
    today = israel_date(now)
    if is_rest_day(today):
        return []
    rows = (
        db.query(SocialPost.id, SocialPost.scheduled_for)
        .filter(
            SocialPost.status == "queued",
            SocialPost.approved_at.isnot(None),
            SocialPost.publish_started_at.is_(None),
            SocialPost.scheduled_for <= now,
        )
        .order_by(SocialPost.scheduled_for)
        .all()
    )
    return [rid for rid, slot in rows if israel_date(slot) == today]


def _claim_post(db: Session, post_id: Any, now: datetime) -> bool:
    """One conditional UPDATE, committed before any Meta call: only one
    process wins a row, and a crash after it leaves a visible claim."""
    won = (
        db.query(SocialPost)
        .filter(
            SocialPost.id == post_id,
            SocialPost.status == "queued",
            SocialPost.approved_at.isnot(None),
            SocialPost.publish_started_at.is_(None),
        )
        .update({SocialPost.publish_started_at: now}, synchronize_session=False)
    )
    db.commit()
    return bool(won == 1)


def _not_publishable(db: Session, producer: Producer | None) -> bool:
    """The business left, withdrew consent, became a test, or lost its page
    after the approval. cancel_queued normally beats this; never publish."""
    from app.services.social_post_queue import owned_by_test

    return bool(
        producer is None
        or producer.status != "approved"
        or producer.social_consent_at is None
        or not producer.slug
        or owned_by_test(db, producer)
    )


def close_stuck(db: Session, *, now: datetime | None = None) -> int:
    """A claim that never finished → failed «לא ידוע אם עלה», and Sapir
    hears. Never re-sent."""
    now = now or datetime.now(timezone.utc)
    rows = (
        db.query(SocialPost)
        .filter(
            SocialPost.status == "queued",
            SocialPost.publish_started_at.isnot(None),
            SocialPost.publish_started_at < now - STUCK_AFTER,
        )
        .all()
    )
    for row in rows:
        row.status = "failed"  # type: ignore[assignment]
        row.error = UNKNOWN_OUTCOME  # type: ignore[assignment]
    db.commit()
    for row in rows:
        producer = (
            db.query(Producer).filter(Producer.id == row.producer_id).first()
            if row.producer_id
            else None
        )
        _tell_admin(producer, UNKNOWN_OUTCOME, live=False)
    return len(rows)


def close_lost_stories(db: Session, *, now: datetime) -> int:
    """The process stopped between the live post and its story, so neither the
    story's outcome nor the mails were recorded. Say «לא ידוע» and tell both
    now; the story is never re-sent."""
    rows = (
        db.query(SocialPost)
        .filter(
            SocialPost.status == "published",
            SocialPost.published_via == "meta",
            # Empty on a post recorded by hand: nothing of it was lost.
            SocialPost.publish_started_at.isnot(None),
            SocialPost.published_at < now - STUCK_AFTER,
            SocialPost.story_image_url.isnot(None),
            SocialPost.collaborator.isnot(None),
            SocialPost.story_published_at.is_(None),
            func.coalesce(SocialPost.error, "").notlike(f"%{STORY_PREFIX}%"),
        )
        .with_for_update(skip_locked=True)
        .all()
    )
    for row in rows:
        _note_story_error(row, f"{STORY_PREFIX}{STORY_UNKNOWN}")
    db.commit()
    for row in rows:
        producer = (
            db.query(Producer).filter(Producer.id == row.producer_id).first()
            if row.producer_id
            else None
        )
        on_facebook = FACEBOOK_PREFIX not in str(row.error)
        if producer is not None:
            _tell_owner(db, row, producer, on_facebook=on_facebook)
        _tell_admin(
            producer,
            str(row.error),
            live=True,
            on_facebook=on_facebook,
            story_failed=True,
        )
    return len(rows)


def publish_due_posts(db: Session, *, now: datetime | None = None) -> int:
    """Publish every approved post whose slot has come today. Returns how many
    went out."""
    if not is_enabled():
        return 0
    now = now or datetime.now(timezone.utc)
    close_stuck(db, now=now)
    close_lost_stories(db, now=now)
    sent = 0
    for post_id in _due_post_ids(db, now):
        if not _claim_post(db, post_id, now):
            continue
        row = db.query(SocialPost).filter(SocialPost.id == post_id).one()
        producer = (
            db.query(Producer).filter(Producer.id == row.producer_id).first()
            if row.producer_id
            else None
        )
        if producer is None or _not_publishable(db, producer):
            row.status = "skipped"  # type: ignore[assignment]
            db.commit()
            continue
        try:
            out = publish_to_meta(row)
        except Exception as exc:  # noqa: BLE001 — any refusal fails the post, once
            message = str(exc) if isinstance(exc, PublishError) else type(exc).__name__
            row.status = "failed"  # type: ignore[assignment]
            row.error = message[:2000]  # type: ignore[assignment]
            db.commit()
            log.warning("[SOCIAL] post %s failed: %s", row.id, message)
            _tell_admin(producer, message, live=False)
            continue
        row.status = "published"  # type: ignore[assignment]
        row.published_via = "meta"  # type: ignore[assignment]
        row.published_at = datetime.now(timezone.utc)  # type: ignore[assignment]
        row.external_post_id = out.media_id  # type: ignore[assignment]
        row.post_url = out.permalink  # type: ignore[assignment]
        row.error = out.facebook_error  # type: ignore[assignment]
        db.commit()
        sent += 1
        log.info("[SOCIAL] post %s published (%s)", row.id, out.media_id)
        story_error = _send_story(db, row, producer)
        _tell_owner(db, row, producer, on_facebook=out.facebook_error is None)
        if out.facebook_error or story_error:
            _tell_admin(
                producer,
                " · ".join(e for e in (out.facebook_error, story_error) if e),
                live=True,
                on_facebook=out.facebook_error is None,
                story_failed=story_error is not None,
            )
    return sent


def _note_story_error(row: SocialPost, error: str) -> None:
    """Beside the post's own note (a Facebook one stays)."""
    row.error = "\n".join(str(e) for e in (row.error, error) if e)  # type: ignore[assignment]  # error is a nullable Column() text; the story's note joins the post's own


def _send_story(db: Session, row: SocialPost, producer: Producer) -> str | None:
    """Publish the row's story when it has one, and record how it went beside
    the post. The picture and the tag carry the handle of the approval: if the
    business changed it or withdrew since, no story. Returns the error, or None."""
    from app.services.social_post_queue import collaborator_handle

    if not row.story_image_url or not row.collaborator:
        return None
    error: str | None
    try:
        db.refresh(producer)
        stale = _not_publishable(db, producer) or (
            collaborator_handle(producer) != row.collaborator
        )
        error = f"{STORY_PREFIX}{STORY_STALE}" if stale else publish_story(row)
        if error is None:
            row.story_published_at = datetime.now(timezone.utc)  # type: ignore[assignment]  # story_published_at is a Column() datetime; mypy types the field as Column[datetime]
        else:
            _note_story_error(row, error)
        db.commit()
    except Exception:  # noqa: BLE001 — the post is live; its mails still go
        db.rollback()
        log.exception("[SOCIAL] story of post not recorded")
        error = f"{STORY_PREFIX}{STORY_UNKNOWN}"
        try:
            # Written, or close_lost_stories would send the same mails again.
            _note_story_error(row, error)
            db.commit()
        except Exception:  # noqa: BLE001 — as above
            db.rollback()
            log.exception("[SOCIAL] unknown story of post not recorded")
    return error


def _tell_owner(
    db: Session, row: SocialPost, producer: Producer, *, on_facebook: bool
) -> None:
    from app.services.content_notifications import notify_owner_brand_post
    from app.services.social_post_queue import owner_mail_args

    try:
        args = owner_mail_args(db, row, producer)
        if args is not None:
            to, name, url, collab, path, test_cause = args
            notify_owner_brand_post(
                to,
                name,
                url,
                collab,
                path,
                test_cause=test_cause,
                on_facebook=on_facebook,
                tagged_in_story=row.story_published_at is not None,
            )
    except Exception:  # noqa: BLE001 — the post is out; a mail never undoes it
        rollback_or_log(db, "social owner mail")
        log.exception("[SOCIAL] owner mail failed for post %s", row.id)


def _tell_admin(
    producer: Producer | None,
    error: str,
    *,
    live: bool,
    on_facebook: bool = False,
    story_failed: bool = False,
) -> None:
    from app.services.content_notifications import notify_admin_brand_post_failed

    name = str(producer.name) if producer is not None else "בית עסק שנמחק"
    try:
        notify_admin_brand_post_failed(
            name,
            error,
            live_on_instagram=live,
            on_facebook=on_facebook,
            story_failed=story_failed,
        )
    except Exception:  # noqa: BLE001 — logged; the row already says what happened
        log.exception("[SOCIAL] admin mail failed")


@heartbeat(
    "social-publish-noon", cron_monitor_config(PUBLISH_CRON, timezone=PUBLISH_TZ)
)
def run_social_publish_job() -> None:
    """The scheduled job. Any exception is logged and swallowed, so the
    scheduler thread never dies."""
    from app.database import SessionLocal
    from app.sentry import capture_background_exception

    db = SessionLocal()
    try:
        sent = publish_due_posts(db)
        log.info("[SOCIAL-PUBLISH] run complete sent=%s", sent)
    except Exception as exc:  # noqa: BLE001 — the scheduler must survive
        db.rollback()
        capture_background_exception(exc, task="social_publish")
        log.error("[SOCIAL-PUBLISH] run crashed", exc_info=True)
    finally:
        db.close()


def register_social_publisher(scheduler: Any) -> bool:
    """Add the job, production only: nothing else may post to our accounts."""
    from apscheduler.triggers.cron import CronTrigger

    from app.services.outbound_guard import is_production

    if not is_production():
        return False
    scheduler.add_job(
        run_social_publish_job,
        CronTrigger.from_crontab(PUBLISH_CRON, timezone=PUBLISH_TZ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    log.info("[SOCIAL-PUBLISH] job registered (%s %s)", PUBLISH_CRON, PUBLISH_TZ)
    return True
