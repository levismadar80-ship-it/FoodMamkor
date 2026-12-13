"""
Module:   request_photo_purge
Purpose:  Once a week, delete the photos sent with a sample-page request
          (Cloudinary `mehamakor/requests/`) once they are 60 days old, unless
          one is used on a business page by then (Sapir 13/12/2026).
Touches:  Cloudinary Admin API (list by prefix) and destroy, through
          cloudinary_utils.destroy_image, which skips an asset any row of
          the image registry still stores (services/image_refs.py).
Does NOT: touch the lead's notes (the URLs stay there and stop opening), run
          outside production (staging may share the cloud, and its database
          does not know which photos production pages use), or sweep any other
          folder (backend/scripts/cleanup_cloudinary_orphans.py, by hand).
Related:  backend/app/services/request_photos.py REQUEST_FOLDER ·
          backend/app/services/cloudinary_usage_alert.py (same job shape) ·
          app/startup.py register_scheduler_jobs.
History:  MEH-4399 (creation, rule-5a finding on #6452: the folder was never
          freed; Sapir chose «delete after 60 days»).
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable
from datetime import datetime, timedelta, timezone
from typing import Any

from app.config import settings
from app.market import MARKET
from app.services.job_heartbeat import cron_monitor_config, heartbeat
from app.services.request_photos import REQUEST_FOLDER

log = logging.getLogger(__name__)

JOB_ID = "meh_4399_request_photo_purge"
# "sun", not "0": APScheduler reads 0 as Monday, Sentry as Sunday (review).
PURGE_CRON = "0 4 * * sun"  # Sunday 04:00 Israel
PURGE_TZ = MARKET.time_zone
MAX_AGE_DAYS = 60
#: At most this many deletions a week: each one runs the registry check, so a
#: backlog drains over weeks instead of one long run (review on #6452).
MAX_PER_RUN = 200
_PAGE = 500

Asset = dict[str, Any]


def _list_folder() -> Iterable[Asset]:
    """Every image under the requests folder, page by page. Raises on an API
    error (the caller logs it and deletes nothing)."""
    import cloudinary
    import cloudinary.api

    cloudinary.config(
        cloud_name=settings.cloudinary_cloud_name,
        api_key=settings.cloudinary_api_key,
        api_secret=settings.cloudinary_api_secret,
    )
    cursor: str | None = None
    while True:
        kwargs: dict[str, Any] = {
            "prefix": REQUEST_FOLDER + "/",
            "type": "upload",
            "resource_type": "image",
            "max_results": _PAGE,
        }
        if cursor:
            kwargs["next_cursor"] = cursor
        page = cloudinary.api.resources(**kwargs)
        yield from page.get("resources", [])
        cursor = page.get("next_cursor")
        if not cursor:
            return


def old_request_photos(assets: Iterable[Asset], now: datetime) -> list[str]:
    """The secure URLs of the assets in the requests folder created more than
    MAX_AGE_DAYS before `now`. An asset with no readable date is kept."""
    cutoff = now - timedelta(days=MAX_AGE_DAYS)
    old: list[str] = []
    for asset in assets:
        pid = str(asset.get("public_id", ""))
        url = asset.get("secure_url")
        if not pid.startswith(REQUEST_FOLDER + "/") or not isinstance(url, str):
            continue
        try:
            created = datetime.fromisoformat(
                str(asset.get("created_at", "")).replace("Z", "+00:00")
            )
        except ValueError:
            continue
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        if created < cutoff:
            old.append(url)
    return old


def purge_request_photos(
    db: Any,
    now: datetime | None = None,
    list_assets: Callable[[], Iterable[Asset]] = _list_folder,
) -> int:
    """Delete the old ones. Returns how many were deleted or already gone.
    A photo some row of the image registry stores (used on a business page)
    is kept; a failed reference check deletes nothing. Never raises."""
    from app.cloudinary_utils import destroy_image, extract_public_id
    from app.services.image_refs import referenced_public_ids

    if not settings.cloudinary_cloud_name:
        return 0
    now = now or datetime.now(timezone.utc)
    try:
        urls = old_request_photos(list_assets(), now)[:MAX_PER_RUN]
        pids = {u: extract_public_id(u, bypass_reserved=True) for u in urls}
        used = referenced_public_ids(db, [p for p in pids.values() if p])
    except Exception as exc:  # noqa: BLE001 — a scheduled job never raises
        log.warning("[REQUEST-PHOTO-PURGE] skipped: %s", type(exc).__name__)
        return 0
    deleted = 0
    for url, pid in pids.items():
        # The id parsed from the URL must itself be in the folder (review).
        if pid is None or pid in used or not pid.startswith(REQUEST_FOLDER + "/"):
            continue
        if destroy_image(url, context="request-photo-purge", db=db):
            deleted += 1
    log.info("[REQUEST-PHOTO-PURGE] %d of %d old photos deleted", deleted, len(urls))
    return deleted


@heartbeat(
    "request-photo-purge-weekly", cron_monitor_config(PURGE_CRON, timezone=PURGE_TZ)
)
def run_request_photo_purge() -> None:
    """The weekly job."""
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        purge_request_photos(db)
    finally:
        db.close()


def register_request_photo_purge(scheduler: Any) -> bool:
    """Add the weekly job, production only (see Does NOT)."""
    from apscheduler.triggers.cron import CronTrigger

    from app.services.outbound_guard import is_production

    if not is_production():
        return False
    scheduler.add_job(
        run_request_photo_purge,
        CronTrigger.from_crontab(PURGE_CRON, timezone=PURGE_TZ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=6 * 3600,
    )
    log.info("[REQUEST-PHOTO-PURGE] job registered (%s %s)", PURGE_CRON, PURGE_TZ)
    return True
