"""
Module:   social_publisher
Purpose:  Publish the approved brand post of the day (MEH-3327, Sapir 16/12:
          «כמו הגדולים: כפתור אישור ו-Meta»). A queued post that Sapir
          approved on /admin/social-posts goes out at its 12:00 slot to
          Mehamakor's Instagram (with a Collab invite to the business) and
          Facebook Page, through the Meta Graph API, the way Buffer or
          Metricool publish after an approval.
Touches:  social_posts (queued → published | failed); Meta Graph API
          (graph.facebook.com); the owner mail and an admin mail on failure.
Does NOT: publish an unapproved post, publish twice, retry a failure (a failed
          post waits for Sapir), or run outside production or without
          META_PUBLISH_TOKEN. Queueing is services/social_post_queue.py.
Related:  app/routers/admin_social_posts.py (approve) · app/startup.py (the
          job) · docs/features/brand-posts.md · docs/STATE_MACHINES.md.
History:  MEH-3327 (creation, 16/12/2026).
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.market import MARKET
from app.models import Producer
from app.models.social_posts import SocialPost
from app.services.job_heartbeat import cron_monitor_config, heartbeat

log = logging.getLogger(__name__)

# Every 15 minutes 12:00–14:45 Israel, so a deploy over noon publishes a
# little late rather than not at all; each row is locked before it is sent.
PUBLISH_CRON = "*/15 12-14 * * *"
PUBLISH_TZ = MARKET.time_zone
JOB_ID = "meh_3327_social_publish_noon"

GRAPH = "https://graph.facebook.com/v21.0"
# Not secrets: the ids of our own accounts (docs/ACCESS.md).
IG_USER_ID = "17841427777150370"  # @meha_makor
FB_PAGE_ID = "1088677131001002"  # «מהמקור»
_TIMEOUT = 30.0
# An image container is usually ready at once; Meta documents polling its
# status_code before media_publish.
_READY_POLLS = 6
_READY_WAIT_S = 5.0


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


def _call(method: str, path: str, **params: Any) -> dict[str, Any]:
    params["access_token"] = settings.meta_publish_token.strip()
    try:
        r = httpx.request(
            method,
            f"{GRAPH}/{path}",
            params=params if method == "GET" else None,
            data=params if method != "GET" else None,
            timeout=_TIMEOUT,
        )
    except httpx.HTTPError as exc:
        raise PublishError(f"Meta did not answer: {type(exc).__name__}") from None
    try:
        body: dict[str, Any] = r.json()
    except ValueError:
        body = {}
    if r.status_code >= 400 or "error" in body:
        err = body.get("error") or {}
        # The token is never in Meta's error text; only its message is kept.
        raise PublishError(
            f"{path.split('/')[-1]}: {err.get('message') or r.status_code}"
            f" (code {err.get('code')})"
        )
    return body


def _wait_ready(container_id: str) -> None:
    for _ in range(_READY_POLLS):
        status = _call("GET", container_id, fields="status_code").get("status_code")
        if status == "FINISHED":
            return
        if status in ("ERROR", "EXPIRED"):
            raise PublishError(f"Instagram could not take the image ({status})")
        time.sleep(_READY_WAIT_S)
    raise PublishError("Instagram did not finish the image in time")


def publish_to_meta(row: SocialPost) -> Published:
    """Instagram first (the main channel, with the Collab invite), then the
    Facebook Page. Instagram failing fails the post; Facebook failing after
    Instagram went out is noted on the row, not a failure."""
    params: dict[str, Any] = {"image_url": row.image_url, "caption": row.caption}
    if row.collaborator:
        params["collaborators"] = f'["{row.collaborator}"]'
    container = _call("POST", f"{IG_USER_ID}/media", **params)["id"]
    _wait_ready(container)
    media_id = str(
        _call("POST", f"{IG_USER_ID}/media_publish", creation_id=container)["id"]
    )
    permalink: str | None
    try:
        permalink = _call("GET", media_id, fields="permalink").get("permalink")
    except PublishError:
        permalink = None
    facebook_error = None
    try:
        page_token = _call("GET", FB_PAGE_ID, fields="access_token")["access_token"]
        _fb_photo(page_token, row)
    except (PublishError, KeyError) as exc:
        facebook_error = f"פייסבוק: {exc}"
    return Published(media_id, permalink, facebook_error)


def _fb_photo(page_token: str, row: SocialPost) -> None:
    try:
        r = httpx.post(
            f"{GRAPH}/{FB_PAGE_ID}/photos",
            data={
                "url": row.image_url,
                "message": row.caption,
                "access_token": page_token,
            },
            timeout=_TIMEOUT,
        )
    except httpx.HTTPError as exc:
        raise PublishError(f"Meta did not answer: {type(exc).__name__}") from None
    body = r.json() if r.content else {}
    if r.status_code >= 400 or "error" in body:
        raise PublishError(
            str((body.get("error") or {}).get("message") or r.status_code)
        )


def _due(db: Session, now: datetime) -> list[SocialPost]:
    return (
        db.query(SocialPost)
        .filter(
            SocialPost.status == "queued",
            SocialPost.approved_at.isnot(None),
            SocialPost.scheduled_for <= now,
        )
        .order_by(SocialPost.scheduled_for)
        .all()
    )


def publish_due(db: Session, *, now: datetime | None = None) -> int:
    """Publish every approved post whose slot has come. Each row is locked
    and re-read first, so two runs never send one post twice. Returns how
    many went out."""
    if not is_enabled():
        return 0
    now = now or datetime.now(timezone.utc)
    sent = 0
    for candidate in _due(db, now):
        row = (
            db.query(SocialPost)
            .filter(SocialPost.id == candidate.id)
            .with_for_update(skip_locked=True)
            .populate_existing()
            .first()
        )
        if row is None or row.status != "queued" or row.approved_at is None:
            db.rollback()
            continue
        producer = (
            db.query(Producer).filter(Producer.id == row.producer_id).first()
            if row.producer_id
            else None
        )
        if producer is None or producer.status != "approved":
            # Left the site after the approval: cancel_queued normally beat
            # us to it; never publish a page that is gone.
            row.status = "skipped"  # type: ignore[assignment]
            db.commit()
            continue
        try:
            out = publish_to_meta(row)
        except PublishError as exc:
            row.status = "failed"  # type: ignore[assignment]
            row.error = str(exc)[:2000]  # type: ignore[assignment]
            db.commit()
            log.warning("[SOCIAL] post %s failed: %s", row.id, exc)
            _tell_admin_failed(producer, str(exc))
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
        _tell_owner(db, row, producer)
        if out.facebook_error:
            _tell_admin_failed(producer, out.facebook_error)
    return sent


def _tell_owner(db: Session, row: SocialPost, producer: Producer) -> None:
    from app.services.content_notifications import notify_owner_brand_post
    from app.services.social_post_queue import owner_mail_args

    try:
        args = owner_mail_args(db, row, producer)
        if args is not None:
            to, name, url, collab, path, test_cause = args
            notify_owner_brand_post(to, name, url, collab, path, test_cause=test_cause)
    except Exception:  # noqa: BLE001 — the post is out; a mail never undoes it
        log.exception("[SOCIAL] owner mail failed for post %s", row.id)


def _tell_admin_failed(producer: Producer, error: str) -> None:
    from app.services.content_notifications import notify_admin_brand_post_failed

    try:
        notify_admin_brand_post_failed(str(producer.name), error)
    except Exception:  # noqa: BLE001 — logged; the row already says failed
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
        sent = publish_due(db)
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
        misfire_grace_time=10 * 60,
    )
    log.info("[SOCIAL-PUBLISH] job registered (%s %s)", PUBLISH_CRON, PUBLISH_TZ)
    return True
