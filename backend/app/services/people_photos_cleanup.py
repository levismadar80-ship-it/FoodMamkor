# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   people_photos_cleanup
Purpose:  Delete the photos of people that no row uses: one picked and never
          sent with a review, one whose deletion failed, a copy that a stopped
          move left. Without it such a photo would stay public for good, also
          after the account was deleted. Nightly, production only.
Touches:  Cloudflare R2 (ListObjectsV2, DeleteObjects); Cloudinary, only the
          original of a moved photo that no row uses (people_photos.destroy);
          Sentry (a report when something was not deleted).
Does NOT: touch any key that is not exactly a photo of a person in this
          environment's folder (people_photos.PREFIX), or clean the copies of
          business photos (image_mirror.sweep_missing).
Related:  backend/app/services/image_mirror.py (run_image_mirror_sweep),
          backend/app/services/people_photos.py.
History:  MEH-4837 (creation).
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import Text, cast

from app.cloudinary_utils import destroy_image
from app.config import settings
from app.services import image_mirror, people_photos
from app.services.image_refs import (
    ARRAY_URL_SOURCES,
    JSONB_URL_SOURCES,
    SCALAR_URL_SOURCES,
    jsonb_urls,
)

log = logging.getLogger("app.people_photos")

# Time to finish writing the review the photo was picked for.
MIN_AGE = timedelta(days=2)
# More unused photos than this, and more than half of all there are, reads as
# a database that lost rows and not as photos people removed.
SUSPICIOUS = 20


def _photos_in_bucket(client: Any) -> dict[str, datetime]:
    """Every photo of a person in the bucket, with its newest write."""
    out: dict[str, datetime] = {}
    kwargs = {"Bucket": settings.r2_images_bucket, "Prefix": people_photos.PREFIX}
    while True:
        page = client.list_objects_v2(**kwargs)
        for item in page.get("Contents", []):
            pid = people_photos.id_of_key(item["Key"])
            if pid:
                out[pid] = max(out.get(pid, item["LastModified"]), item["LastModified"])
        if not page.get("IsTruncated"):
            return out
        kwargs["ContinuationToken"] = page["NextContinuationToken"]


def _used() -> set[str | None]:
    """The photos any image column shows, also one that is not meant to."""
    from app.database import SessionLocal

    used: set[str | None] = set()
    with SessionLocal() as db:
        for column in (*SCALAR_URL_SOURCES, *ARRAY_URL_SOURCES, *JSONB_URL_SOURCES):
            query = db.query(column).filter(cast(column, Text).contains("/people/"))
            for (value,) in query:
                urls = value if isinstance(value, list) else [value]
                urls = [*urls, *jsonb_urls(value)]
                used |= {people_photos.photo_id(url) for url in urls}
    return used


def _delete_unused(pid: str) -> bool:
    from app.database import SessionLocal

    # With a session, destroy_image first asks whether any row uses the photo.
    with SessionLocal() as db:
        url = people_photos.url_of(pid)
        return destroy_image(url, context="people-photo-cleanup", db=db)


def delete_unused_people_photos() -> int:
    """How many were deleted. Never raises; problems go to Sentry."""
    if not image_mirror.r2_configured():
        return 0
    try:
        stored = _photos_in_bucket(image_mirror._client())
        limit = datetime.now(UTC) - MIN_AGE
        old = {pid for pid, written in stored.items() if written < limit}
        unused = sorted(old - _used())
    except Exception as exc:
        image_mirror._report_sweep(f"people photos cleanup: {type(exc).__name__}")
        return 0
    if len(unused) > max(SUSPICIOUS, len(stored) // 2):
        image_mirror._report_sweep(
            f"{len(unused)} of {len(stored)} photos of people look unused, kept all"
        )
        return 0
    deleted = sum(_delete_unused(pid) for pid in unused)
    if unused:
        log.info("[PEOPLE-PHOTOS] deleted %d of %d unused", deleted, len(unused))
    if deleted < len(unused):
        image_mirror._report_sweep(
            f"{len(unused) - deleted} unused photos of people were not deleted"
        )
    return deleted
