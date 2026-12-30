# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   people_photos_cleanup
Purpose:  Delete the photos of people that no row uses: one picked and never
          sent with a review, one whose deletion failed, a copy that a stopped
          move left. Without it such a photo would stay public for good, also
          after the account was deleted. A photo waits GRACE from the first
          night it was seen unused, so a business deleted by mistake can still
          come back from a backup with its photos. Nightly, production only.
Touches:  Cloudflare R2 (ListObjectsV2, DeleteObjects, and one small object of
          its own that holds those first nights); Cloudinary, only the
          original of a moved photo that no row uses (people_photos.destroy);
          Sentry (a report when something was not deleted).
Does NOT: touch any key that is not exactly a photo of a person in this
          environment's folder (people_photos.PREFIX), or clean the copies of
          business photos (image_mirror.sweep_missing).
Related:  backend/app/services/image_mirror.py (run_image_mirror_sweep),
          backend/app/services/people_photos.py.
History:  MEH-4837 (creation); MEH-4839 (the wait counts from the first night
          a photo was unused, not from its upload).
"""

import json
import logging
from collections.abc import Callable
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
    still_needed,
)

log = logging.getLogger("app.people_photos")

# As long as a database backup is kept (docs/BACKUPS.md): a row that comes back
# from one finds its photo. Also the time to send a form its photo is picked for.
GRACE = timedelta(days=7)
# More unused photos than this, and more than half of all there are, reads as
# a database that lost rows and not as photos people removed.
SUSPICIOUS = 20


def _notes_key() -> str:
    """Not a photo's key, so nothing serves it and nothing cleans it."""
    return f"{people_photos.PREFIX}unused.json"


def _keys_in_bucket(client: Any) -> set[str]:
    out: set[str] = set()
    kwargs = {"Bucket": settings.r2_images_bucket, "Prefix": people_photos.PREFIX}
    while True:
        page = client.list_objects_v2(**kwargs)
        out |= {item["Key"] for item in page.get("Contents", [])}
        if not page.get("IsTruncated"):
            return out
        kwargs["ContinuationToken"] = page["NextContinuationToken"]


def _first_nights(client: Any, keys: set[str], notes_key: str) -> dict[str, str]:
    """Photo -> the first night in a row that no row used it."""
    if notes_key not in keys:
        return {}
    got = client.get_object(Bucket=settings.r2_images_bucket, Key=notes_key)
    return dict(json.loads(got["Body"].read()))


def waited_long_enough(
    client: Any, keys: set[str], unused: set[str], notes_key: str, grace: timedelta
) -> list[str]:
    """The unused photos whose wait is over. Writes tonight's notes first: a
    photo that is in use again drops out and starts over next time."""
    now = datetime.now(UTC)
    before = _first_nights(client, keys, notes_key)
    notes = {pid: before.get(pid, now.isoformat()) for pid in sorted(unused)}
    if notes != before:
        client.put_object(
            Bucket=settings.r2_images_bucket,
            Key=notes_key,
            Body=json.dumps(notes).encode(),
            ContentType="application/json",
        )
    return [p for p, at in notes.items() if datetime.fromisoformat(at) <= now - grace]


def used_photos(
    fragment: str, id_of: Callable[[object], str | None]
) -> set[str | None]:
    """The photos any image column shows, also one that is not meant to.
    `fragment` is in every such address, `id_of` reads the photo's id from it."""
    from app.database import SessionLocal

    used: set[str | None] = set()
    with SessionLocal() as db:
        for column in (*SCALAR_URL_SOURCES, *ARRAY_URL_SOURCES, *JSONB_URL_SOURCES):
            query = db.query(column).filter(
                cast(column, Text).contains(fragment), *still_needed(column)
            )
            for (value,) in query:
                urls = value if isinstance(value, list) else [value]
                urls = [*urls, *jsonb_urls(value)]
                used |= {id_of(url) for url in urls}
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
        client = image_mirror._client()
        keys = _keys_in_bucket(client)
        stored = {pid for key in keys if (pid := people_photos.id_of_key(key))}
        unused = waited_long_enough(
            client,
            keys,
            stored - used_photos("/people/", people_photos.photo_id),
            _notes_key(),
            GRACE,
        )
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
