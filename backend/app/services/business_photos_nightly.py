# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   business_photos_nightly
Purpose:  Once a night, for new business photos: render the sizes that are
          missing, take off the site the ones no page has used for 30 days,
          and delete for good what was deleted 30 days ago. So an unneeded
          photo goes within 60 days, and until then it can come back.
          Also counts the unused photos among the old ones at Cloudinary.
Touches:  Cloudflare R2 (S3 API); Sentry (the job failed); reads the image
          columns (image_refs.py); lists Cloudinary.
Does NOT: delete anything at Cloudinary: the old photos are Sapir's decision
          (30/12/2026), the count is what she decides by. Count a hidden
          business's photos as unused: its row holds them.
Related:  business_photos.py; image_mirror.run_image_mirror_sweep (the caller,
          production only, so photos/test/ is never rendered again at night).
History:  MEH-4225 (creation).

To bring back a photo deleted by mistake within 30 days: copy
`deleted/photos/<id>.jpg` to `photos/<id>.jpg` in the bucket; the next night
renders its sizes. A page has to use it again by then, or it is taken off.
"""

import logging
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Any

from app.cloudinary_utils import SITE_PICTURES, destroy_image, extract_public_id
from app.config import settings
from app.services import business_photos, image_mirror
from app.services.people_photos_cleanup import (
    SUSPICIOUS,
    used_photos,
    waited_long_enough,
)

log = logging.getLogger("app.business_photos")

KEEP_DELETED = timedelta(days=30)
# From the first night no row used it: a page is built over days, and photos are
# uploaded before the page is saved.
UNUSED_FOR = timedelta(days=30)
# Per night. A photo takes 1-2 s to render.
MAX_RENDERS = 100
# DO NOT raise without a reason: they bound what one wrong night can remove.
MAX_FORGOTTEN = 200
MAX_REMOVED = 200


def _listing(client: Any, prefix: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    kwargs = {"Bucket": settings.r2_images_bucket, "Prefix": prefix}
    while True:
        page = client.list_objects_v2(**kwargs)
        out.update({item["Key"]: item for item in page.get("Contents", [])})
        if not page.get("IsTruncated"):
            return out
        kwargs["ContinuationToken"] = page["NextContinuationToken"]


def _each(work: Callable[[str], None], items: list[str]) -> int:
    """How many succeeded. One failure does not stop the rest."""
    done = 0
    for item in items:
        try:
            work(item)
            done += 1
        except Exception:
            log.exception("[BUSINESS-PHOTOS] nightly step failed for %s", item)
    return done


def nightly() -> None:
    """Never raises; a failure goes to Sentry."""
    if not image_mirror.r2_configured():
        return
    for step in (_remove_unused, _nightly, _count_unused_old):
        try:
            step()
        except Exception as exc:
            image_mirror._report_sweep(f"business photos: {type(exc).__name__}")


def _remove_unused() -> None:
    from app.database import SessionLocal

    client = image_mirror._client()
    listed = _listing(client, business_photos.PREFIX)
    keys = set(listed)
    photos = {pid: key for key in keys if (pid := business_photos.photo_of_key(key))}
    unused = set(photos) - used_photos("/photos/", business_photos.photo_shown_by)
    notes = f"{business_photos.PREFIX}unused.json"
    # The date of the file too: one sent again today may be in an unsaved form.
    old = datetime.now(UTC) - UNUSED_FOR
    ready = [
        pid
        for pid in waited_long_enough(client, keys, unused, notes, UNUSED_FOR)
        if listed[photos[pid]]["LastModified"] <= old
    ]
    if len(ready) > len(photos) // 2:
        # Reads as a database that lost rows, not as photos nobody wanted. With
        # few photos it can also be a few trials, so only many are reported.
        told = f"{len(ready)} of {len(photos)} business photos look unused, kept all"
        log.warning("[BUSINESS-PHOTOS] %s", told)
        if len(ready) > SUSPICIOUS:
            image_mirror._report_sweep(told)
        return

    def remove(pid: str) -> None:
        # With a session, destroy_image asks again whether any row uses it.
        with SessionLocal() as db:
            url = business_photos.url_of_key(photos[pid])
            if not destroy_image(url, context="unused business photo", db=db):
                raise RuntimeError("not deleted")

    removed = _each(remove, ready[:MAX_REMOVED])
    log.info("[BUSINESS-PHOTOS] unused %d, removed %d", len(unused), removed)


def _count_unused_old() -> None:
    def pid_of(url: object) -> str | None:
        text = url if isinstance(url, str) else None
        return extract_public_id(text, bypass_reserved=True)

    if not settings.cloudinary_cloud_name:
        return
    stored = {pid for url in image_mirror._stored_image_urls() if (pid := pid_of(url))}
    mine = {pid for pid in stored if not pid.startswith(SITE_PICTURES)}
    unused = mine - used_photos("cloudinary", pid_of)
    folders = Counter("/".join(pid.split("/")[:2]) for pid in unused)
    log.info(
        "[BUSINESS-PHOTOS] old photos at Cloudinary: %d, unused %d: %s",
        len(stored),
        len(unused),
        dict(folders.most_common(60)),
    )
    names = sorted(unused)
    for at in range(0, len(names), 50):  # by name: a copy and its twin look alike
        log.info(
            "[BUSINESS-PHOTOS] unused at Cloudinary: %s", " ".join(names[at : at + 50])
        )


def _nightly() -> None:
    client, bucket = image_mirror._client(), settings.r2_images_bucket
    on_site = _listing(client, business_photos.PREFIX)
    photos = {pid: key for key in on_site if (pid := business_photos.photo_of_key(key))}

    def render(pid: str) -> None:
        got = client.get_object(Bucket=bucket, Key=photos[pid])
        business_photos.render_sizes(pid, got["Body"].read())

    def forget(key: str) -> None:
        client.delete_object(Bucket=bucket, Key=key)

    unfinished = [
        pid for pid in photos if f"{pid}/{business_photos.DONE}" not in on_site
    ]
    # The newest first, so ones that fail every night never hold back a new one.
    unfinished.sort(key=lambda p: on_site[photos[p]]["LastModified"], reverse=True)
    limit = datetime.now(UTC) - KEEP_DELETED
    waiting = _listing(client, f"{business_photos.DELETED}{business_photos.PREFIX}")
    old = [key for key, item in waiting.items() if item["LastModified"] <= limit]
    rendered = _each(render, unfinished[:MAX_RENDERS])
    folders = {key.rpartition("/")[0] for key in on_site} - set(photos)
    leftovers = [
        pid for pid in sorted(folders) if business_photos.photo_of_key(f"{pid}.jpg")
    ]
    _each(partial(business_photos.drop_leftover_sizes, client), leftovers)
    forgotten = _each(forget, old[:MAX_FORGOTTEN])
    log.info(
        "[BUSINESS-PHOTOS] %d photos; rendered %d of %d, forgotten %d of %d",
        len(photos),
        rendered,
        len(unfinished),
        forgotten,
        len(old),
    )
