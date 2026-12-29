# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   people_photos
Purpose:  Keep photos of people, and screenshots of what people wrote, in our
          own Cloudflare R2 bucket and nowhere else (Sapir, 25/12/2026). Which
          columns hold them: people_photo_columns.py. Builds and reads their URLs, stores the cleaned JPEG,
          and deletes it.
Touches:  Cloudflare R2 (S3 API PutObject / HeadObject / DeleteObjects) through
          image_mirror's client and settings; no new variable.
Does NOT: decide who may upload or what is allowed on a photo (routers/upload.py,
          review_photos.py), serve it (infra/cloudflare/image-cache/worker.js),
          or copy business photos (image_mirror.py, whose nightly cleanup leaves
          `people/` alone, MEH-4836).
Related:  backend/app/cloudinary_utils.py (extract_public_id and destroy_image
          read these URLs too, so every cleanup path frees them),
          backend/app/services/image_ownership.py (whose photo it is),
          backend/app/services/people_photos_move.py (the photos from before),
          backend/app/services/people_photos_cleanup.py (photos no row uses).
History:  MEH-4837 (creation: reviews and profiles); MEH-4839 (the other four).
"""

import hashlib
import hmac
import io
import logging
import re
import uuid
from typing import TYPE_CHECKING, Any

from PIL import Image, ImageOps

from app.config import settings
from app.market import MARKET
from app.services.outbound_guard import is_production

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

log = logging.getLogger("app.people_photos")

# Staging and production share one bucket. Everything outside production has a
# folder of its own, so neither can show, delete or clean up the other's photos.
PREFIX = "people/" if is_production() else "people/test/"
REVIEWS = "reviews"
AVATARS = "avatars"
OWNERS = "owners"  # the owner photo on a business page
PRAISE = "praise"  # screenshots of customers' messages (MEH-4271)
ORDERS = "orders"  # the buyer's photo on a custom order (MEH-4390)
CONSENT = "consent"  # the owner's written consent, admin only (MEH-3377)
KINDS = (REVIEWS, AVATARS, OWNERS, PRAISE, ORDERS, CONSENT)
SQUARE = (AVATARS, OWNERS)
WITH_THUMB = (REVIEWS, PRAISE, ORDERS)
# A phone screenshot is tall: cut to the size of a photo, its text gets too
# small to read.
SCREENSHOTS = (PRAISE, CONSENT)
SCREENSHOT_BOX = (1200, 4000)
AVATAR_SIDE = 400
# A person's face sits above the middle of a portrait photo.
AVATAR_CENTERING = (0.5, 0.35)
# The site shows a review photo at 72px and full screen; the small copy keeps
# the row light. 320 wide, also when the photo is a tall screenshot. frontend/lib/cloudinary.js asks for it by this suffix.
THUMB_BOX = (320, 1280)
THUMB_SUFFIX = "-320"
JPEG_QUALITY = 85
# A day, not the year of a business photo: a deleted photo of a person also
# leaves the browsers that already loaded it. The Worker sends the same.
CACHE_CONTROL = "public, max-age=86400"
# On a photo that was moved from Cloudinary: the address of the original, which
# stays there until Sapir decides. Deleting the photo deletes that one too.
ORIGINAL_META = "original"

_HOST = f"https://img.{MARKET.site_domain}/"
_URL = re.compile(
    rf"^{re.escape(_HOST)}(?P<id>{PREFIX}(?P<kind>{'|'.join(KINDS)})/"
    r"(?P<owner>[0-9a-f]{20})/[0-9a-f]{32})\.jpg\Z"
)


class StoreFailed(RuntimeError):
    """R2 did not take the photo. Nothing was stored anywhere else."""


def photo_id(url: object) -> str | None:
    """`people/<kind>/<owner>/<hex>` when `url` is exactly one of these photos,
    else None. This is the asset id the rest of the code compares photos by."""
    match = _URL.match(url) if isinstance(url, str) else None
    return match["id"] if match else None


def is_kind(url: object, kind: str) -> bool:
    return (photo_id(url) or "").startswith(f"{PREFIX}{kind}/")


def url_of(pid: str) -> str:
    return f"{_HOST}{pid}.jpg"


def new_id(kind: str, owner: str) -> str:
    return f"{PREFIX}{kind}/{owner}/{uuid.uuid4().hex}"


def moved_id(kind: str, owner: str, old_url: str) -> str:
    """The id of a photo moved from `old_url`: always the same one, so a move
    that stopped halfway is overwritten the next night and leaves no second
    copy. Keyed with our secret, as hard to guess as a random id."""
    message = f"person-photo:{owner}:{old_url}".encode()
    digest = hmac.new(settings.secret_key.encode(), message, hashlib.sha256)
    return f"{PREFIX}{kind}/{owner}/{digest.hexdigest()[:32]}"


def id_of_key(key: str) -> str | None:
    """The photo an object in the bucket belongs to, else None."""
    return photo_id(f"{_HOST}{key.replace(f'{THUMB_SUFFIX}.jpg', '.jpg')}")


def keys_of(pid: str) -> list[str]:
    """Every object one photo has."""
    keys = [f"{pid}.jpg"]
    if pid.startswith(tuple(f"{PREFIX}{kind}/" for kind in WITH_THUMB)):
        keys.append(f"{pid}{THUMB_SUFFIX}.jpg")
    return keys


def _jpeg(img: Image.Image) -> bytes:
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    return out.getvalue()


def _thumb(jpeg: bytes) -> bytes:
    with Image.open(io.BytesIO(jpeg), formats=("JPEG",)) as img:
        img.thumbnail(THUMB_BOX)
        return _jpeg(img)


def avatar_jpeg(clean: bytes) -> bytes:
    """The 400px square of an already cleaned JPEG (review_photos.strip_metadata)."""
    with Image.open(io.BytesIO(clean), formats=("JPEG",)) as img:
        square = ImageOps.fit(
            img,
            (AVATAR_SIDE, AVATAR_SIDE),
            Image.Resampling.LANCZOS,
            centering=AVATAR_CENTERING,
        )
    return _jpeg(square)


def clean_photo(contents: bytes, sniffed: str, kind: str) -> bytes | None:
    """The photo as we keep it for this kind: a JPEG with no metadata, at the
    size of the kind. None for a HEIC; raises review_photos.Unreadable."""
    from app.services import review_photos

    if kind in SCREENSHOTS:
        return review_photos.strip_metadata(contents, sniffed, box=SCREENSHOT_BOX)
    jpeg = review_photos.strip_metadata(contents, sniffed)
    return avatar_jpeg(jpeg) if jpeg and kind in SQUARE else jpeg


def store(pid: str, jpeg: bytes, *, original: str | None = None) -> str:
    """Write one cleaned JPEG under `pid` and return its URL. Raises
    StoreFailed; it never falls back to another host."""
    from app.services import image_mirror

    if not image_mirror.r2_configured():
        raise StoreFailed("R2 is not configured")
    bodies = {f"{pid}.jpg": jpeg}
    for key in keys_of(pid)[1:]:
        bodies[key] = _thumb(jpeg)
    try:
        client = image_mirror._client()
        # The full photo last: while it is missing, nothing points at the rest.
        for key, body in reversed(bodies.items()):
            client.put_object(
                Bucket=settings.r2_images_bucket,
                Key=key,
                Body=body,
                ContentType="image/jpeg",
                CacheControl=CACHE_CONTROL,
                Metadata={ORIGINAL_META: original} if original else {},
            )
    except Exception as exc:
        raise StoreFailed(type(exc).__name__) from exc
    return url_of(pid)


def _original(client: Any, pid: str) -> str | None:
    """The Cloudinary address a moved photo came from; None for a new one or
    one that is already gone."""
    from app.services.image_mirror import _head_exists

    key = f"{pid}.jpg"
    if not _head_exists(client, key):
        return None
    head = client.head_object(Bucket=settings.r2_images_bucket, Key=key)
    value = (head or {}).get("Metadata", {}).get(ORIGINAL_META)
    return str(value) if value else None


def destroy(pid: str, context: str = "", db: "Session | None" = None) -> bool:
    """Delete a photo, and the Cloudinary original it was moved from. False on
    a real failure, with the photo still in place; the nightly cleanup tries
    again (people_photos_cleanup.py)."""
    if db is None:
        # The original is never destroyed without asking whether a row uses it.
        from app.database import SessionLocal

        with SessionLocal() as own:
            return destroy(pid, context, own)
    from app.cloudinary_utils import destroy_image
    from app.services import image_mirror

    if not image_mirror.r2_configured():
        return True  # dev: nothing remote to delete
    try:
        client = image_mirror._client()
        original = _original(client, pid)
        if original and not destroy_image(original, context=context, db=db):
            return False
        gone = client.delete_objects(
            Bucket=settings.r2_images_bucket,
            Delete={"Objects": [{"Key": k} for k in keys_of(pid)], "Quiet": True},
        )
    except Exception as exc:
        log.error("people photo not deleted [%s] %s: %s", context, pid, exc)
        return False
    if (gone or {}).get("Errors"):
        log.error("people photo not deleted [%s] %s: refused", context, pid)
        return False
    return True
