# guard-ok: [tool.mypy].files is in pyproject.toml, Sapir's; mypy --strict run by hand
"""
Module:   business_photos
Purpose:  Keep NEW photos of businesses and their products in our own
          Cloudflare R2 bucket (Sapir, 30/12/2026: only the new ones, the old
          stay in Cloudinary). Builds and reads their URLs, cleans the
          picture, writes it, renders the sizes the site shows, and deletes.
Touches:  Cloudflare R2 through image_mirror's client; Cloudinary, one private
          upload of a small copy of a tall photo to learn where the faces are,
          deleted at once.
Does NOT: move or delete an old photo. Hold photos of people
          (people_photos.py) or certificates (upload.py). Keep a second copy
          outside Cloudflare: Sapir put that off on 30/12/2026, to come back to
          at about 1,000 new photos. Without R2, or on any failure,
          routers/upload.py stores at Cloudinary as before.
Related:  business_photos_nightly.py (missing sizes, deleted photos),
          infra/cloudflare/image-cache/worker.js (serves them, deployed FIRST),
          frontend/lib/cloudinary.js (picks the size),
          backend/app/cloudinary_utils.py (extract_public_id, destroy_image).
History:  MEH-4225 (creation).

Tried on our own photos on 30/12/2026: two resizing servers (imgproxy, imagor;
6 photos) gave the same size and quality as this code, slower; two free face
finders (pigo, face-api) missed faces that Cloudinary found. A third, OpenCV's
YuNet (Apache-2.0, model MIT), found every face Cloudinary did on 7 photos, in
about 20 ms. Not used: it adds about 180 MB to the server. It is the one to take
if we ever leave Cloudinary.
"""

import hashlib
import io
import logging
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from PIL import Image, ImageCms, ImageOps

from app.config import settings
from app.market import MARKET
from app.services.outbound_guard import is_production

log = logging.getLogger("app.business_photos")

# Staging and production share one images bucket (see people_photos.PREFIX).
PREFIX = "photos/" if is_production() else "photos/test/"
# The long side of what we keep. frontend/lib/prepare-upload.js sends the same.
BOX = (2000, 2000)
# A cut-out logo stays a PNG, which is several times heavier than a JPEG.
CUTOUT_BOX = (1200, 1200)
# image_mirror renders nothing smaller; it would be tried again every night.
MIN_SIDE = 8
JPEG_QUALITY = 88
# An Instagram post (social_post_queue.py): Meta takes a JPEG, 4:5 at the tallest.
POST_SIZE = (1080, 1350)
# Written when every size is there. A photo without it is rendered again at night.
DONE = "done"
# On a photo that was sent more than once, see take_down.
AGAIN = "again"
AGAIN_WAIT = timedelta(days=1)
# A deleted photo waits here 30 days (business_photos_nightly.py). The Worker
# serves nothing under this folder, so it is off the site at once.
DELETED = "deleted/"
_FACE_COPY_SIDE = 1000
_FORMATS = ("JPEG", "PNG", "WEBP", "GIF")

_HOST = f"https://img.{MARKET.site_domain}/"
_URL = re.compile(
    rf"^{re.escape(_HOST)}(?P<id>{PREFIX}[0-9a-f]{{20}}/[0-9a-f]{{32}})\.(?:jpg|png)\Z"
)
_SHOWN = re.compile(
    rf"^{re.escape(_HOST)}(?P<id>{PREFIX}[0-9a-f]{{20}}/[0-9a-f]{{32}})"
    r"(?:\.(?:jpg|png)|/[\w.-]+)(?:\?.*)?\Z"
)
_KEY = re.compile(rf"^(?P<id>{PREFIX}[0-9a-f]{{20}}/[0-9a-f]{{32}})\.(?:jpg|png)\Z")


def business_photo_id(url: object) -> str | None:
    """`photos/<owner>/<hex>` when `url` is exactly one of these photos, else
    None. The asset id the rest of the code compares photos by."""
    match = _URL.match(url) if isinstance(url, str) else None
    return match["id"] if match else None


def photo_shown_by(url: object) -> str | None:
    """The photo behind an address of it or of one of its sizes: a queued
    Instagram post holds `post.jpg`, and the photo is in use because of it. For
    asking what is in use, never for whose it is: that needs the exact address."""
    match = _SHOWN.match(url) if isinstance(url, str) else None
    return match["id"] if match else None


def url_of_key(key: str) -> str:
    return f"{_HOST}{key}"


def photo_of_key(key: str) -> str | None:
    """The photo a source belongs to; None for any other key."""
    match = _KEY.match(key)
    return match["id"] if match else None


def folder_of(owner: str) -> str:
    return f"{PREFIX}{owner}/"


def copy_url(url: str, name: str) -> str | None:
    """The address of one rendered size ("4x3-w640.webp", "post.jpg")."""
    pid = business_photo_id(url)
    return f"{_HOST}{pid}/{name}" if pid else None


# --- the picture --------------------------------------------------------------


def _in_srgb(img: Image.Image, icc: bytes | None) -> Image.Image:
    """An iPhone photo is Display P3. Its profile is dropped with the rest of
    the metadata, so the colours are converted first or the food turns pale."""
    if not icc or img.mode not in ("RGB", "RGBA"):
        return img
    try:
        done = ImageCms.profileToProfile(
            img,
            ImageCms.ImageCmsProfile(io.BytesIO(icc)),
            ImageCms.createProfile("sRGB"),
        )
    except Exception:  # a broken profile: the pixels as they are
        return img
    return done or img


def clean_business_photo(contents: bytes) -> tuple[bytes, str]:
    """(bytes, "jpg" | "png"): upright, at most BOX, with no EXIF, GPS or any
    other metadata. A picture with see-through parts stays a PNG. Raises on
    anything Pillow cannot open, a HEIC included."""
    from app.services import review_photos

    with review_photos._DECODE_SLOTS:
        with Image.open(io.BytesIO(contents), formats=_FORMATS) as opened:
            w, h = opened.size
            if w * h > review_photos.MAX_PIXELS:
                raise ValueError(f"{w}x{h}")
            if min(w, h) < MIN_SIDE:  # no size can be made of it
                raise ValueError(f"{w}x{h}")
            icc = opened.info.get("icc_profile")
            opened.draft("RGB", BOX)
            opened.seek(0)
            img = ImageOps.exif_transpose(opened)
        cutout = False
        if img.has_transparency_data:
            img = img.convert("RGBA")
            cutout = any(img.getchannel("A").histogram()[:255])
        img = _in_srgb(img if cutout else img.convert("RGB"), icc)
        img.thumbnail(CUTOUT_BOX if cutout else BOX, Image.Resampling.LANCZOS)
        # Pixels only, into a fresh image: nothing of the file rides along.
        fresh = Image.new(img.mode, img.size)
        fresh.paste(img)
        out = io.BytesIO()
        if cutout:
            fresh.save(out, format="PNG", optimize=True)
            return out.getvalue(), "png"
        fresh.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
        return out.getvalue(), "jpg"


def _type_of_key(key: str) -> str:
    kinds = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}
    return kinds.get(key.rsplit(".", 1)[-1], "text/plain")


def put(
    client: Any, bucket: str, key: str, body: bytes, notes: dict[str, str] | None = None
) -> None:
    from app.services.image_mirror import IMMUTABLE

    client.put_object(
        Bucket=bucket,
        Key=key,
        Body=body,
        ContentType=_type_of_key(key),
        CacheControl=IMMUTABLE,
        Metadata=notes or {},
    )


# --- storing ------------------------------------------------------------------


def keep_photo(contents: bytes, owner: str) -> str:
    """Clean one photo, write it to the images bucket and return its URL. Raises
    when that failed: the caller stores it at Cloudinary instead. The sizes are
    rendered after the answer.

    The name is a fingerprint of the file, so the same file sent twice by one
    owner is one photo with one address, never a second copy (30/12/2026: 61 of
    the photos at Cloudinary were there two or three times)."""
    from app.services import image_mirror

    body, ext = clean_business_photo(contents)
    pid = f"{folder_of(owner)}{hashlib.sha256(contents).hexdigest()[:32]}"
    key = f"{pid}.{ext}"
    client, bucket = image_mirror._client(), settings.r2_images_bucket
    again = key in _sources(client, pid)
    # Written again too: its date is what take_down goes by.
    put(client, bucket, key, body, {AGAIN: "1"} if again else None)
    if not (again and _is_stored(client, f"{pid}/{DONE}")):
        image_mirror._executor.submit(_render_quietly, pid, body)
    return f"{_HOST}{key}"


def try_keep(contents: bytes, owner: str) -> str | None:
    """`keep_photo`, or None for any reason it could not."""
    try:
        return keep_photo(contents, owner)
    except Exception as exc:
        log.error("[BUSINESS-PHOTOS] kept at Cloudinary: %s", type(exc).__name__)
        return None


# --- the sizes ----------------------------------------------------------------


def copy_names() -> list[str]:
    from app.services import image_mirror as im

    sizes = [
        f"{crop}-w{width}.webp"
        for crop in im.MIRROR_RATIOS
        for width in (*im.MIRROR_WIDTHS, im.WIDE_WIDTH)
    ]
    return [*sizes, "og.jpg", "post.jpg", DONE]


def _faces(body: bytes) -> Any:
    """The box around the faces, or None. Raises NoFaceAnswer."""
    import cloudinary.uploader

    from app.cloudinary_utils import CLOUDINARY_TIMEOUT_S, configure_cloudinary
    from app.services.image_mirror import NoFaceAnswer, box_around

    configure_cloudinary()
    with Image.open(io.BytesIO(body)) as opened:
        small = opened.convert("RGB")
    small.thumbnail((_FACE_COPY_SIDE, _FACE_COPY_SIDE))
    out = io.BytesIO()
    small.save(out, format="JPEG", quality=80)
    # Private: no public address, and the nightly copy does not list it.
    temp = f"mehamakor/tmp/{uuid.uuid4().hex}"
    try:
        asset = cloudinary.uploader.upload(
            out.getvalue(),
            timeout=CLOUDINARY_TIMEOUT_S,
            public_id=temp,
            type="private",
            resource_type="image",
            faces=True,
        )
    except Exception as exc:
        raise NoFaceAnswer(temp) from exc
    try:
        cloudinary.uploader.destroy(
            temp, timeout=CLOUDINARY_TIMEOUT_S, type="private", resource_type="image"
        )
    except Exception as exc:
        log.error("[BUSINESS-PHOTOS] %s left at Cloudinary: %s", temp, exc)
    if "faces" not in asset:
        raise NoFaceAnswer(temp)
    return box_around(asset)


def _post_jpeg(body: bytes, keep: Any) -> bytes:
    from app.services.image_mirror import _crop_to

    with Image.open(io.BytesIO(body)) as opened:
        img = opened.convert("RGBA")
    flat = Image.new("RGB", img.size, "white")
    flat.paste(img, mask=img.getchannel("A"))
    filled = ImageOps.fit(_crop_to(flat, POST_SIZE, keep), POST_SIZE)
    out = io.BytesIO()
    filled.save(out, format="JPEG", quality=90, optimize=True)
    return out.getvalue()


def size_keys(pid: str) -> list[str]:
    return [f"{pid}/{name}" for name in copy_names()]


def _sources(client: Any, pid: str) -> list[str]:
    listed = client.list_objects_v2(Bucket=settings.r2_images_bucket, Prefix=f"{pid}.")
    return [item["Key"] for item in listed.get("Contents", [])]


def _is_stored(client: Any, key: str) -> bool:
    listed = client.list_objects_v2(Bucket=settings.r2_images_bucket, Prefix=key)
    return any(item["Key"] == key for item in listed.get("Contents", []))


def _just_sent_again(client: Any, key: str) -> bool:
    head = client.head_object(Bucket=settings.r2_images_bucket, Key=key)
    recent = head["LastModified"] > datetime.now(UTC) - AGAIN_WAIT
    return recent and AGAIN in (head.get("Metadata") or {})


def _delete(client: Any, keys: list[str]) -> bool:
    gone = client.delete_objects(
        Bucket=settings.r2_images_bucket,
        Delete={"Objects": [{"Key": key} for key in keys], "Quiet": True},
    )
    errors = (gone or {}).get("Errors")
    if errors:
        log.error("[BUSINESS-PHOTOS] not deleted: %s", errors[:3])
    return not errors


def drop_leftover_sizes(client: Any, pid: str) -> None:
    if not _sources(client, pid):
        _delete(client, size_keys(pid))


def render_sizes(pid: str, body: bytes) -> None:
    """Write every size of one photo. When nobody could say where the faces
    are, the sizes are centred and DONE is left out, so the night asks again."""
    from app.services import image_mirror as im

    keep, asked = None, True
    if im._is_tall(im._upright_size(body)):
        try:
            keep = _faces(body)
        except im.NoFaceAnswer:
            log.warning("[BUSINESS-PHOTOS] no face answer for %s", pid, exc_info=True)
            asked = False
    copies = {
        ("og.jpg" if crop == im.OG_RATIO else f"{crop}-w{width}.webp"): data
        for (crop, width), data in im.render_variants(body, keep).items()
    }
    copies["post.jpg"] = _post_jpeg(body, keep)
    if asked:
        copies[DONE] = b"ok"
    client = im._client()
    for name, data in copies.items():
        put(client, settings.r2_images_bucket, f"{pid}/{name}", data)
    drop_leftover_sizes(client, pid)  # deleted while its sizes were being made


def _render_quietly(pid: str, body: bytes) -> None:
    try:
        render_sizes(pid, body)
    except Exception:  # the Worker shows the photo itself meanwhile
        log.exception("[BUSINESS-PHOTOS] sizes of %s wait for the night", pid)


# --- reading and deleting -----------------------------------------------------


def read_photo(url: str) -> tuple[str, bytes] | None:
    """(media type, bytes) of a stored photo, for the AI that reads a stamp.
    None when it cannot be read."""
    from app.services import image_mirror

    if business_photo_id(url) is None:
        return None
    key = url.removeprefix(_HOST)
    bucket = settings.r2_images_bucket
    try:
        got = image_mirror._client().get_object(Bucket=bucket, Key=key)
        return _type_of_key(key), got["Body"].read()
    except Exception:
        log.warning("[BUSINESS-PHOTOS] %s not read", key, exc_info=True)
        return None


def take_down(pid: str, context: str = "") -> bool:
    """Take a photo off the site. The photo itself waits 30 days under DELETED.
    False on a real failure; nothing is deleted before that copy is there.

    A photo sent again within the last day stays: it may be in a form that is
    not saved yet, which no row shows. If nobody saves it, the night takes it."""
    from app.services import image_mirror

    if not image_mirror.r2_configured():
        log.error("[BUSINESS-PHOTOS] %s not deleted [%s]: no storage", pid, context)
        return False
    client, bucket = image_mirror._client(), settings.r2_images_bucket
    try:
        keys = _sources(client, pid)
        if any(_just_sent_again(client, key) for key in keys):
            log.info("[BUSINESS-PHOTOS] %s stays, just sent again [%s]", pid, context)
            return True
        for key in keys:
            client.copy_object(
                Bucket=bucket,
                Key=f"{DELETED}{key}",
                CopySource={"Bucket": bucket, "Key": key},
            )
        # Every size by name, not by listing: one written late is caught too.
        return _delete(client, [*keys, *size_keys(pid)])
    except Exception as exc:
        log.error("[BUSINESS-PHOTOS] %s not deleted [%s]: %s", pid, context, exc)
        return False
