# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   image_upload
Purpose:  Takes in an uploaded picture: its size and real type are checked, then it is stored in the folder of its owner.
Does NOT: hold a route; routers/upload.py does.
Related:  backend/app/routers/upload.py.
History:  Moved out of routers/upload.py, unchanged, because other files use it too (MEH-4467).
"""

import asyncio
import logging
import uuid
from typing import Any

import httpx
from app.api_errors import api_error_detail
from app.cloudinary_utils import CLOUDINARY_TIMEOUT_S, configure_cloudinary
from app.config import settings
from app.models import User
from app.services import business_photos, people_photos
from app.services.image_mirror import (
    DOWNLOAD_TIMEOUT_S,
    r2_configured,
    schedule_mirror,
    source_url,
)
from app.services.image_ownership import owner_key
from app.services.image_type import _sniff_image_type
from fastapi import HTTPException, UploadFile

log = logging.getLogger("app.upload")


MAX_FILE_SIZE = 5 * 1024 * 1024  # 5 MB — matches docs/SECURITY.md fix 6


async def read_validated_image(file: UploadFile) -> bytes:
    """Read the upload once, enforce MAX_FILE_SIZE, and sniff magic bytes.

    MEH-3456: moved verbatim out of the four routes below, which each carried
    a copy, so every image route (and the admin's product photo) shares ONE
    size cap and ONE sniff.
    """
    # Capped at MAX_FILE_SIZE + 1 so oversized uploads still fail cheaply
    # without OOM-ing the process.
    contents = await file.read(MAX_FILE_SIZE + 1)
    if len(contents) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=400,
            detail=f"תמונה גדולה מדי (מקסימום {MAX_FILE_SIZE // 1024 // 1024}MB)",
        )
    if not contents:
        raise HTTPException(status_code=400, detail="קובץ ריק")
    # SECURITY FIX #6: sniff the real format from magic bytes, don't trust
    # the client-reported content_type.
    if _sniff_image_type(contents[:32]) is None:
        raise HTTPException(
            status_code=400,
            detail="רק תמונות JPG/PNG/WebP/GIF/HEIC מותרות",
        )
    return contents


# MEH-3906: several admin threads upload gallery photos from one browser, so
# they share one IP and hit the 20/hour per-IP limit (429). The admin gets her
# own bucket on this same route, keyed per admin user; everyone else keeps
# 20/hour per IP. Admin uploads are exempt from the per-IP bucket only.
# MEH-4229: 20 → 40. The gallery cap went from 3 to 20, and this bucket is
# shared with product photos, so 20/hour could not fill one gallery.
UPLOAD_IMAGE_LIMIT = "40/hour"


def store_in_own_folder(source: bytes | str, user: Any) -> str:
    """Store an image in the uploader's own folder and return its URL.

    MEH-4225: in our own bucket (business_photos.py). What only Cloudinary can
    open for us, a link or a HEIC, passes through it. Any failure leaves the
    photo at Cloudinary, as before. `source` is validated bytes, or an https
    link that Cloudinary fetches itself (the admin MCP's pictures by link,
    services/mcp_admin_draft_sections.py): this server never opens the link.
    Raises whatever the Cloudinary client raises; each caller words it."""
    import cloudinary
    import cloudinary.uploader

    ours = r2_configured()
    through = isinstance(source, str) or _sniff_image_type(source[:32]) == "heic"
    if ours and not isinstance(source, str) and not through:
        kept = business_photos.try_keep(source, owner_key(user.id))
        if kept:
            return kept
    configure_cloudinary()
    # SECURITY FIX #6: use a UUID public_id (not file.filename), and
    # resource_type="image" which makes Cloudinary reject non-images
    # server-side as a second layer of defense.
    result = cloudinary.uploader.upload(
        source,
        timeout=CLOUDINARY_TIMEOUT_S,  # MEH-4443
        # MEH-3247: per-uploader folder. image_ownership refuses a NEW
        # image URL outside the caller's own folder on every write.
        folder=f"mehamakor/u/{owner_key(user.id)}",
        public_id=uuid.uuid4().hex,
        resource_type="image",
        transformation=[{"width": 2000 if ours and through else 1200, "crop": "limit"}],
    )
    url = str(result["secure_url"])
    if ours and through:
        kept = _take_over(url, str(result["public_id"]), owner_key(user.id))
        if kept:
            return kept
    schedule_mirror(url)  # MEH-4190: copy to R2 for delivery
    return url


def _take_over(url: str, public_id: str, owner: str) -> str | None:
    """MEH-4225: move a photo that just passed through Cloudinary into our own
    bucket, and delete it there. None = it stays at Cloudinary."""
    import cloudinary.uploader

    try:
        got = httpx.get(source_url(url), timeout=DOWNLOAD_TIMEOUT_S)
        got.raise_for_status()
    except Exception as exc:
        log.error("photo not read back from Cloudinary: %s", type(exc).__name__)
        return None
    kept = business_photos.try_keep(got.content, owner)
    if kept:
        # Uploaded a moment ago under a random name: no row can hold it, so it
        # is deleted directly, on staging too (destroy_image refuses there).
        try:
            cloudinary.uploader.destroy(
                public_id, timeout=CLOUDINARY_TIMEOUT_S, resource_type="image"
            )
        except Exception as exc:
            log.error("%s left at Cloudinary: %s", public_id, type(exc).__name__)
    return kept


async def _upload_to_own_folder(contents: bytes, user: User) -> str:
    """Store validated bytes in the uploader's own folder and return the URL.

    Moved out of upload_image (MEH-3456) so the admin's product-photo route
    stores exactly the way the general upload does.
    """
    if not settings.cloudinary_cloud_name:
        # Dev fallback: return a local placeholder URL that won't trigger
        # the Next.js remote-image SVG guard.
        return f"/placeholder-image.png?name={uuid.uuid4().hex[:8]}"

    try:
        return await asyncio.to_thread(store_in_own_folder, contents, user)
    except HTTPException:
        raise
    except Exception as e:
        log.error("Cloudinary upload failed: %s", e)
        raise HTTPException(
            status_code=500, detail="שגיאה בהעלאת התמונה. נסו שוב בעוד רגע"
        )


# MEH-4837: no HEIC on a photo of a person (see _clean_person_photo).
_PERSON_PHOTO_FORMAT_DETAIL = api_error_detail(
    "person_photo_format", "רק קבצי תמונה מותרים: JPG, PNG, WEBP, GIF"
)


_REVIEW_UPLOAD_FAILED_DETAIL = api_error_detail(
    "upload_failed", "שגיאה בהעלאת התמונה. נסו שוב בעוד רגע"
)


def _no_image_store() -> bool:
    """Dev and CI: neither R2 nor Cloudinary is configured."""
    return not r2_configured() and not settings.cloudinary_cloud_name


async def _clean_person_photo(contents: bytes, kind: str) -> bytes:
    """The photo as a JPEG with no metadata, or a 400. MEH-4837: a photo of a
    person is opened here or not at all, never by an outside service."""
    from app.services import review_photos

    sniffed = _sniff_image_type(contents[:32]) or ""
    try:
        jpeg = await asyncio.to_thread(
            people_photos.clean_photo, contents, sniffed, kind
        )
    except review_photos.Unreadable:
        jpeg = None
    if jpeg is None:
        raise HTTPException(status_code=400, detail=_PERSON_PHOTO_FORMAT_DETAIL)
    return jpeg


async def _store_person_photo(jpeg: bytes, kind: str, whose: object) -> str:
    pid = people_photos.new_id(kind, owner_key(whose))
    try:
        return await asyncio.to_thread(people_photos.store, pid, jpeg)
    except people_photos.StoreFailed as exc:
        # DO NOT fall back to Cloudinary here (MEH-4837).
        log.error("people photo upload failed (%s): %s", kind, exc)
        raise HTTPException(status_code=500, detail=_REVIEW_UPLOAD_FAILED_DETAIL)


async def keep_person_photo(contents: bytes, kind: str, whose: object) -> str:
    """Clean and store one validated photo in the folder of `whose` (a user's
    or a business's id); its URL. With no image store at all, a placeholder."""
    if _no_image_store():
        return f"/placeholder-image.png?{kind}={uuid.uuid4().hex[:8]}"
    jpeg = await _clean_person_photo(contents, kind)
    return await _store_person_photo(jpeg, kind, whose)
