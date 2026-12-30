"""
Module:   image_mirror
Purpose:  Keep a copy of every uploaded Cloudinary image in Cloudflare R2, in
          the site's fixed crops and widths (WebP), so the site can show it from
          img.mehamakor.co.il and Cloudinary stops serving each view.
Touches:  res.cloudinary.com (one download of the stored image), Cloudinary's
          Admin API (where the faces are, for a tall photo; free of credits),
          Cloudflare R2 (S3 API PutObject / HeadObject).
Does NOT: upload to Cloudinary (routers/upload.py does), decide which URL the
          site shows (frontend/lib/cloudinary.js does), or serve images
          (infra/cloudflare/image-cache/worker.js does, falling back to a
          redirect to Cloudinary when a copy is missing).
Related:  backend/app/config.py (r2_* settings), backend/app/cloudinary_utils.py
          (destroy_image also drops the copies).
History:  MEH-4190 (creation): Cloudinary's AUP §4.2 forbids a cache in front
          of it on the Free plan, so images are copied out once instead.
          MEH-4190 review: own one-thread pool, timeouts, a done marker, a
          per-night cap, deletion of copies whose original is gone.
          MEH-4813 (25/12): a crop moves to keep the faces in it. The centred
          crop cut an egg farmer's head off his own card.
          MEH-4836: the nightly cleanup deletes only keys this module writes;
          it had deleted the map's background from the same bucket.
          MEH-4190 (26/12): new images are also looked for every hour. A photo
          put into Cloudinary by hand had no copy until the night, and every
          view of it was billed.
"""

import io
import logging
import re
import threading
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any, NamedTuple

import httpx
from PIL import ExifTags, Image, ImageOps, UnidentifiedImageError

from app.market import MARKET  # MEH-4444
from app.cloudinary_utils import configure_cloudinary  # MEH-4443
from app.config import settings
from app.services.job_heartbeat import (
    cron_monitor_config,
    heartbeat,
)

log = logging.getLogger(__name__)

# MEH-4190: the crops and widths the site asks for (frontend/lib/cloudinary.js
# picks the smallest width at least as wide as the slot, and maps
# IMAGE_RATIOS to these names). "o" is the uncropped image. Crops are centred,
# and move only to keep people's faces in (faces_in, MEH-4813); the rest of
# Cloudinary's g_auto subject detection is not reproduced.
MIRROR_RATIOS: dict[str, tuple[int, int] | None] = {
    "4x3": (4, 3),
    "16x10": (16, 10),
    "1x1": (1, 1),
    "16x9": (16, 9),
    "o": None,
}
MIRROR_WIDTHS: tuple[int, ...] = (320, 640, 1200)
# Uploads are capped at 1200 (routers/upload.py `crop: limit`); only a wider
# site image (the home hero) also gets this width, for the wide shapes only.
WIDE_WIDTH = 1920
WIDE_RATIOS = ("16x9", "o")
WEBP_QUALITY = 80
# MEH-4190 (14/12): the link-preview image (og:image). WhatsApp, Facebook and
# LinkedIn are not all known to read WebP, so this one copy is a JPEG at the
# size Facebook asks for, centre-cropped and scaled to fill it (the Cloudinary
# transformation it replaces, w_1200,h_630,c_fill, also scaled up).
OG_RATIO = "og"
OG_SIZE = (1200, 630)
OG_JPEG_QUALITY = 82
# WhatsApp shows no preview image for an og:image above ~300 KB (MEH-4190).
# A busy photo at q82 can pass it, so the quality steps down until the JPEG
# fits; seeded noise, JPEG's worst case, fits only at q50.
OG_MAX_BYTES = 300 * 1024
OG_QUALITY_STEPS = (OG_JPEG_QUALITY, 75, 68, 60, 50, 40)
# DO NOT shorten — the key carries the Cloudinary version, so a changed image
# gets a new key and a cached old copy can never be shown in its place.
IMMUTABLE = "public, max-age=31536000, immutable"
DOWNLOAD_TIMEOUT_S = 20
# A finished image gets this key last (also for one that cannot be rendered,
# so the sweep does not download it again every night). Bump the version when
# a crop or width is added, and the sweep backfills the new layout.
DONE_PREFIX = "done/v3"
# MEH-4190 (14/12): v2 added the og copy. An image marked under v1 already has
# every WebP copy in R2, so the sweep makes its og copy from the R2 copy
# (o/w1200) and never downloads it from Cloudinary again.
# MEH-4813: v3 keeps faces in the crop. The sweep asks once about each older tall
# photo and copies again only those with a face. The new copy takes the old
# key: a browser that already saw the photo may keep the old crop, everyone
# else gets the new one.
LEGACY_DONE_PREFIXES = ("done/v2", "done/v1")
# Pillow's own bomb limit is ~179MP; nothing on the site is near 40MP, and a
# full-size bitmap is held in the one web process while it is rendered.
MAX_SOURCE_PIXELS = 40_000_000
MAX_WEBP_SIDE = 16383  # libwebp's limit on either side
MIN_SOURCE_SIDE = 8

# Only our own cloud, plain stored images (no transformation in the path).
_PLAIN_UPLOAD = re.compile(
    r"^https://res\.cloudinary\.com/(?P<cloud>[a-z0-9_-]+)/image/upload/"
    r"(?P<rest>v\d+/[A-Za-z0-9_./-]+\.(?:jpe?g|png|webp|gif|heic|heif|avif))$",
    re.IGNORECASE,
)

# DO NOT use asyncio.to_thread here — the default pool is the one the
# Cloudinary uploads run on; a burst of copies would queue the uploads behind
# them. One thread: copies wait for each other, never for an upload.
_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="r2-mirror")
_client_lock = threading.Lock()
_client_cache: Any = None


class Unrenderable(Exception):
    """The source cannot become WebP (too big, too small, not an image)."""


class Box(NamedTuple):
    """A rectangle in shares of the image (0 to 1), so it holds at any size."""

    left: float
    top: float
    right: float
    bottom: float


# Above this height/width a crop cuts enough off the top to reach a head
# (a 4:3 photo is 0.75, a square 1.0). Wider photos are not asked about: an
# Admin API call each, of the 500 an hour the Free plan allows.
FACE_CHECK_MIN_TALL = 0.86
# Cloudinary's box already reaches the hairline. More room above it pushes what
# the person holds out of the bottom of the crop (seen on 4 live photos).
FACE_MARGIN = 0.05


def _is_tall(size: tuple[int, int]) -> bool:
    return size[1] >= size[0] * FACE_CHECK_MIN_TALL


class NoFaceAnswer(Exception):
    """Cloudinary did not say whether the photo has faces. Never read it as
    "nobody in the photo"."""


def faces_in(path: str, size: tuple[int, int]) -> Box | None:
    """The box around every face Cloudinary finds in a stored image, or None
    when there is none. `size` is the photo's upright (width, height). Raises
    NoFaceAnswer."""
    import cloudinary.api

    configure_cloudinary()
    public_id = path.split("/", 1)[1].rsplit(".", 1)[0]
    try:
        asset = cloudinary.api.resource(public_id, faces=True)
    except Exception as exc:
        raise NoFaceAnswer(path) from exc
    w, h = asset["width"], asset["height"]
    if (w - h) * (size[0] - size[1]) < 0:
        # A photo stored on its side with a rotate tag: these boxes would point
        # at the wrong place in the upright photo. The crop stays in the middle.
        log.warning("[R2-MIRROR] face boxes of %s are on their side", path)
        return None
    return box_around(asset)


def box_around(asset: dict[str, Any]) -> Box | None:
    """One box that holds every face in Cloudinary's answer."""
    w, h = asset["width"], asset["height"]
    boxes = [
        (x, y - fh * FACE_MARGIN, x + fw, y + fh)
        for x, y, fw, fh in asset.get("faces") or []
    ]
    if not boxes:
        return None
    lefts, tops, rights, bottoms = zip(*boxes, strict=True)
    return Box(
        max(0.0, min(lefts) / w),
        max(0.0, min(tops) / h),
        min(1.0, max(rights) / w),
        min(1.0, max(bottoms) / h),
    )


class FaceLookups:
    """faces_in for one nightly run: asks once about each photo, and stops
    asking after `limit` photos or a few that got no answer in a row, so the
    run leaves room in Cloudinary's hourly limit for the site itself."""

    def __init__(self, limit: int) -> None:
        self.left = limit
        self.unanswered = 0
        self._in_a_row = 0
        self._answers: dict[str, Box | None] = {}

    @property
    def closed(self) -> bool:
        return self.left <= 0 or self._in_a_row >= SWEEP_MAX_CONSECUTIVE_FAILURES

    def __call__(self, path: str, size: tuple[int, int]) -> Box | None:
        if path in self._answers:
            return self._answers[path]
        if self.closed:
            raise NoFaceAnswer(path)
        self.left -= 1
        try:
            answer = faces_in(path, size)
        except NoFaceAnswer:
            self.unanswered += 1
            self._in_a_row += 1
            raise
        self._in_a_row = 0
        self._answers[path] = answer
        return answer


def r2_configured() -> bool:
    return all(
        (
            settings.r2_account_id,
            settings.r2_images_access_key_id,
            settings.r2_images_secret_access_key,
            settings.r2_images_bucket,
        )
    )


def mirror_path(url: str) -> str | None:
    """The part after /upload/ for a plain image of OUR cloud, else None.

    The frontend derives the same string from the same URL, so the two never
    need to share any stored state.
    """
    if not isinstance(url, str):
        return None
    m = _PLAIN_UPLOAD.match(url)
    if not m or m.group("cloud") != settings.cloudinary_cloud_name:
        return None
    rest = m.group("rest")
    if ".." in rest or "//" in rest:
        return None
    # DO NOT copy kashrut certificates — they are shown only through
    # services/kashrut_cert_proxy.py (MEH-3247), never as public images.
    # Nor a photo sent with a request for a page: anyone can send one, and
    # nobody has looked at it (MEH-4900).
    if any(f"/mehamakor/{f}/" in f"/{rest}" for f in ("kashrut", "requests")):
        return None
    return rest


def mirror_key(ratio: str, width: int, path: str) -> str:
    return f"{ratio}/w{width}/{path}"


def r2_image_url(url: str | None, ratio: str = "o", width: int = 1200) -> str | None:
    """The img.<site> address of one stored copy, for a URL the backend hands
    out (the MCP result card, MEH-4190). The same key frontend/lib/cloudinary.js
    builds; a copy that is not written yet is a 302 back to Cloudinary from
    the Worker. Anything that is not a plain image of our cloud is returned
    unchanged."""
    if ratio not in MIRROR_RATIOS or width not in MIRROR_WIDTHS:
        raise ValueError(f"no stored copy is {ratio} at w{width}")
    from app.services import business_photos  # it imports this module

    if url and business_photos.business_photo_id(url):  # MEH-4225
        return business_photos.copy_url(url, f"{ratio}-w{width}.webp")
    path = mirror_path(url) if url else None
    if path is None:
        return url
    return f"https://img.{MARKET.site_domain}/{mirror_key(ratio, width, path)}"


def done_key(path: str) -> str:
    return f"{DONE_PREFIX}/{path}"


def og_key(path: str) -> str:
    return mirror_key(OG_RATIO, OG_SIZE[0], path)


def all_keys(path: str) -> list[str]:
    """Every key one image can have, the done marker included."""
    keys = [
        mirror_key(name, width, path)
        for name in MIRROR_RATIOS
        for width in (*MIRROR_WIDTHS, WIDE_WIDTH)
    ]
    legacy = [f"{prefix}/{path}" for prefix in LEGACY_DONE_PREFIXES]
    return [*keys, og_key(path), done_key(path), *legacy]


def source_url(url: str) -> str:
    # HEIC/AVIF are not decoded by Pillow here, so Cloudinary hands those over
    # as JPEG: one transformation, once per image.
    if url.lower().rsplit(".", 1)[-1] in {"heic", "heif", "avif"}:
        return url.replace("/image/upload/", "/image/upload/f_jpg,q_95/", 1)
    return url


def _window(size: int, length: int, keep: tuple[float, float] | None) -> int:
    """Where a window of `length` starts on a side of `size`: centred, then
    moved just enough to hold `keep`. What does not fit is cut at the end
    (the chin side, never the forehead)."""
    start = (size - length) // 2
    if keep is not None:
        first, last = round(keep[0] * size), round(keep[1] * size)
        start = min(max(start, last - length), first)
    return max(0, min(start, size - length))


def _crop_to(
    img: Image.Image, ratio: tuple[int, int] | None, keep: Box | None = None
) -> Image.Image:
    """The largest box of this ratio, centred unless that cuts `keep`."""
    if ratio is None:
        return img
    rw, rh = ratio
    w, h = img.size
    if w * rh > h * rw:  # too wide: trim the sides
        nw = h * rw // rh
        left = _window(w, nw, (keep.left, keep.right) if keep else None)
        return img.crop((left, 0, left + nw, h))
    nh = w * rh // rw  # too tall: trim top and bottom
    top = _window(h, nh, (keep.top, keep.bottom) if keep else None)
    return img.crop((0, top, w, top + nh))


def _widths_for(name: str, source_width: int) -> tuple[int, ...]:
    if name in WIDE_RATIOS and source_width > MIRROR_WIDTHS[-1]:
        return (*MIRROR_WIDTHS, WIDE_WIDTH)
    return MIRROR_WIDTHS


def _webp(img: Image.Image, width: int) -> bytes:
    copy = img.copy()
    if copy.width > width:  # never upscale: the browser stretches a small one
        copy.thumbnail((width, MAX_WEBP_SIDE), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    copy.save(buf, "WEBP", quality=WEBP_QUALITY, method=4)
    return buf.getvalue()


def _og_jpeg(img: Image.Image, keep: Box | None = None) -> bytes:
    """The link-preview copy: 1200x630, faces kept in, JPEG (no alpha: a transparent
    logo goes on white, as a chat app would draw it), at most OG_MAX_BYTES."""
    if img.mode in ("RGBA", "LA", "PA"):
        flat = Image.new("RGB", img.size, (255, 255, 255))
        flat.paste(img, mask=img.getchannel("A"))
        img = flat
    filled = ImageOps.fit(
        _crop_to(img, OG_SIZE, keep).convert("RGB"),
        OG_SIZE,
        Image.Resampling.LANCZOS,
        centering=(0.5, 0.5),
    )
    for quality in OG_QUALITY_STEPS:
        buf = io.BytesIO()
        filled.save(buf, "JPEG", quality=quality, optimize=True, progressive=True)
        if buf.tell() <= OG_MAX_BYTES:
            break
    # Past the last step the smallest one is kept: a preview over the limit
    # still beats no copy at all.
    return buf.getvalue()


def _to_rgb(img: Image.Image) -> Image.Image:
    if img.mode in ("I", "I;16", "I;16B", "I;16L"):
        # convert("RGB") clips 16-bit values: mid-grey came out white.
        img = img.convert("I").point(lambda v: v * (1 / 256)).convert("L")
    return img.convert("RGBA" if img.mode in ("RGBA", "LA", "P", "PA") else "RGB")


def _open(source: bytes) -> Image.Image:
    try:
        opened = Image.open(io.BytesIO(source))
    except (UnidentifiedImageError, Image.DecompressionBombError) as exc:
        raise Unrenderable(str(exc)) from exc
    w, h = opened.size  # header only, nothing decoded yet
    if w * h > MAX_SOURCE_PIXELS or min(w, h) < MIN_SOURCE_SIDE:
        raise Unrenderable(f"{w}x{h}")
    return opened


def render_variants(
    source: bytes, keep: Box | None = None
) -> dict[tuple[str, int], bytes]:
    """One WebP per (crop, width), plus the og JPEG, `keep` inside every crop
    it fits in. Raises Unrenderable for a
    source that can never be copied, so the caller marks it done instead of
    retrying."""
    with _open(source) as opened:
        img = _to_rgb(ImageOps.exif_transpose(opened))
    source_width = img.width
    # One downscale up front: every crop is then taken from at most 1920 wide,
    # not from the full original 17 times over.
    img.thumbnail((WIDE_WIDTH, MAX_WEBP_SIDE), Image.Resampling.LANCZOS)
    out: dict[tuple[str, int], bytes] = {}
    for name, ratio in MIRROR_RATIOS.items():
        cropped = _crop_to(img, ratio, keep)
        for width in _widths_for(name, source_width):
            out[(name, width)] = _webp(cropped, width)
    out[(OG_RATIO, OG_SIZE[0])] = _og_jpeg(img, keep)
    return out


def render_og(source: bytes) -> bytes:
    """The og JPEG alone, from an image already in R2 (the v1 upgrade)."""
    with _open(source) as opened:
        img = _to_rgb(ImageOps.exif_transpose(opened))
    return _og_jpeg(img)


def _upright_size(source: bytes) -> tuple[int, int]:
    """(width, height) as shown: a phone photo can be stored on its side."""
    with _open(source) as opened:
        w, h = opened.size
        on_its_side = opened.getexif().get(ExifTags.Base.Orientation, 1) >= 5
    return (h, w) if on_its_side else (w, h)


def _content_type(ratio: str) -> str:
    return "image/jpeg" if ratio == OG_RATIO else "image/webp"


def _client() -> Any:
    """One S3 client for the process (clients are thread-safe, creating one is
    not), with timeouts so a slow R2 cannot hold the copy thread for minutes."""
    global _client_cache
    with _client_lock:
        if _client_cache is None:
            import boto3  # imported lazily: only a configured server pays for it
            from botocore.config import Config

            _client_cache = boto3.client(
                "s3",
                endpoint_url=f"https://{settings.r2_account_id}.r2.cloudflarestorage.com",
                aws_access_key_id=settings.r2_images_access_key_id,
                aws_secret_access_key=settings.r2_images_secret_access_key,
                region_name="auto",
                config=Config(
                    connect_timeout=5,
                    read_timeout=20,
                    retries={"max_attempts": 2, "mode": "standard"},
                ),
            )
        return _client_cache


def _is_done(client: Any, path: str) -> bool:
    """True when the done marker exists. Only a 404 means "not yet": any other
    error (a revoked token, an R2 outage) raises, so the sweep stops instead of
    downloading every image from Cloudinary for nothing."""
    try:
        client.head_object(Bucket=settings.r2_images_bucket, Key=done_key(path))
        return True
    except Exception as exc:
        status = (
            getattr(exc, "response", {})
            .get("ResponseMetadata", {})
            .get("HTTPStatusCode")
        )
        if status == 404:
            return False
        raise


def _head_exists(client: Any, key: str) -> bool:
    """True when the key exists. Only a 404 means no; any other error raises,
    as in _is_done."""
    try:
        client.head_object(Bucket=settings.r2_images_bucket, Key=key)
        return True
    except Exception as exc:
        status = (
            getattr(exc, "response", {})
            .get("ResponseMetadata", {})
            .get("HTTPStatusCode")
        )
        if status == 404:
            return False
        raise


def _mark_done(path: str, client: Any, body: bytes, prefix: str = DONE_PREFIX) -> None:
    client.put_object(
        Bucket=settings.r2_images_bucket,
        Key=f"{prefix}/{path}",
        Body=body,
        ContentType="text/plain",
    )


def _upgrade_one(path: str, client: Any, look: FaceLookups) -> bool:
    """An image finished under an older layout: add what the new one added
    (the og JPEG), from the R2 copy, then the current done marker. False when
    the R2 copy cannot be read or rendered, or a tall photo has a face its old
    crops may have cut; the caller copies it in full. Raises NoFaceAnswer
    before the marker, so the next night asks again."""
    try:
        got = client.get_object(
            Bucket=settings.r2_images_bucket,
            Key=mirror_key("o", MIRROR_WIDTHS[-1], path),
        )
        source = got["Body"].read()
        body = render_og(source)
        size = _upright_size(source)
    except Unrenderable:
        return False
    except Exception as exc:
        status = (
            getattr(exc, "response", {})
            .get("ResponseMetadata", {})
            .get("HTTPStatusCode")
        )
        if status == 404:
            return False
        raise
    client.put_object(
        Bucket=settings.r2_images_bucket,
        Key=og_key(path),
        Body=body,
        ContentType="image/jpeg",
        CacheControl=IMMUTABLE,
    )
    if _is_tall(size) and look(path, size):
        return False
    _mark_done(path, client, b"ok")
    return True


def _copy_one(
    url: str,
    path: str,
    client: Any,
    look: Callable[[str, tuple[int, int]], Box | None] = faces_in,
) -> bool:
    """Download, render, upload, then the done marker. Raises on a transient
    failure (download, R2); True when variants were written, False when the
    source can never be rendered (marked done, so it is not retried).

    When Cloudinary does not say where the faces are, the centred copies get
    the previous layout's marker: the photo shows today, and the nightly sweep
    asks again without downloading it again."""
    resp = httpx.get(source_url(url), timeout=DOWNLOAD_TIMEOUT_S)
    resp.raise_for_status()
    marker = DONE_PREFIX
    try:
        keep = None
        size = _upright_size(resp.content)
        if _is_tall(size):
            try:
                keep = look(path, size)
            except NoFaceAnswer:
                log.warning("[R2-MIRROR] no face answer for %s", path, exc_info=True)
                marker = LEGACY_DONE_PREFIXES[0]
        variants = render_variants(resp.content, keep)
    except Unrenderable as exc:
        log.warning("[R2-MIRROR] %s cannot be copied: %s", path, exc)
        variants = {}
    for (ratio, width), body in variants.items():
        client.put_object(
            Bucket=settings.r2_images_bucket,
            Key=mirror_key(ratio, width, path),
            Body=body,
            ContentType=_content_type(ratio),
            CacheControl=IMMUTABLE,
        )
    if variants:
        _mark_done(path, client, b"ok", marker)
    else:
        _mark_done(path, client, b"unrenderable")
    return bool(variants)


def mirror_image(url: str, client: Any = None) -> bool:
    """Copy one image to R2. True when every width was written.

    Never raises: a failed copy only means the Worker redirects that image to
    Cloudinary, as it did before (fail-open, like the AI features). The nightly
    sweep retries it.
    """
    path = mirror_path(url)
    if path is None or not r2_configured():
        return False
    try:
        return _copy_one(url, path, client or _client())
    except Exception:
        log.exception("[R2-MIRROR] copy failed for %s", path)
        return False


def schedule_mirror(url: str | None) -> None:
    """Fire-and-forget copy after an upload. Never raises and never waits: the
    upload already succeeded, and a copy that does not happen now is made by
    the nightly sweep."""
    try:
        if not url or mirror_path(url) is None or not r2_configured():
            return
        _executor.submit(mirror_image, url)
    except Exception:
        log.exception("[R2-MIRROR] could not schedule a copy")


def _delete_keys(client: Any, keys: list[str]) -> None:
    for i in range(0, len(keys), 1000):  # the S3 DeleteObjects cap
        client.delete_objects(
            Bucket=settings.r2_images_bucket,
            Delete={"Objects": [{"Key": k} for k in keys[i : i + 1000]], "Quiet": True},
        )


def _drop_copies(path: str) -> None:
    try:
        _delete_keys(_client(), all_keys(path))
    except Exception:
        log.exception("[R2-MIRROR] could not delete the copies of %s", path)


def drop_copies(url: str | None) -> None:
    """After the original is destroyed at Cloudinary: delete its copies too, so
    a removed photo is not served from img.mehamakor.co.il. Never raises; the
    nightly sweep deletes any copy whose original is gone."""
    try:
        path = mirror_path(url) if url else None
        if path is None or not r2_configured():
            return
        _executor.submit(_drop_copies, path)
    except Exception:
        log.exception("[R2-MIRROR] could not schedule a delete")


# MEH-4190: nightly sweep. Copies stored images that have no copy yet (the
# first nights are the copy of the existing images, later nights catch an
# upload whose copy failed) and deletes copies whose original is gone. A HEAD
# per image (R2 class B, 10M a month free) decides; only missing images are
# downloaded.
SWEEP_JOB_ID = "meh_4190_image_mirror_sweep"
SWEEP_CRON = "30 3 * * *"
SWEEP_TZ = MARKET.time_zone
# MEH-4190 (26/12): one Admin API call an hour, of the 500 an hour the Free
# plan allows. Three hours back, so a missed run or a restart loses nothing.
NEW_IMAGES_JOB_ID = "meh_4190_image_mirror_hourly"
NEW_IMAGES_CRON = "10 * * * *"
NEW_IMAGES_LOOK_BACK = timedelta(hours=3)
NEW_IMAGES_MAX_FACE_LOOKUPS = 100
_LIST_PAGE = 500
# A copy takes about 1-2 s; 400 a night stays inside the heartbeat's 30
# minutes (job_heartbeat._MAX_RUNTIME_MIN), so the backfill spreads over a
# few nights instead of timing out on the first.
SWEEP_MAX_COPIES = 400
# Cloudinary's Free plan answers 500 Admin API calls an hour, shared with the
# site's own calls; a run that needs more goes on the next night.
SWEEP_MAX_FACE_LOOKUPS = 300
# This many failures in a row means R2 or Cloudinary is down, not one image.
SWEEP_MAX_CONSECUTIVE_FAILURES = 3
# Deleting copies is capped per run. The copies are the backup of Cloudinary,
# and the listing that decides what is an orphan is the input most likely to
# be wrong at the worst moment (an account Cloudinary disabled, a paging bug):
# a short listing reads as "most copies are orphans". Cloudflare's February
# 2026 outage was a cleanup job acting on such an input. Ordinary nights
# delete a handful of keys (one replaced photo is about 9); above this many,
# the run deletes nothing and Sentry is told, and a person looks.
# The refusal repeats every night (orphans only add up), so the way out after
# a person has checked the listing is one run with an explicit
# `sweep_missing(max_delete=N)`, not a higher constant.
SWEEP_MAX_DELETE_KEYS = 100
SWEEP_DELETE_SHARE_DIVISOR = 10  # a tenth of the bucket, integer math


def _stored_image_urls(since: datetime | None = None) -> list[str]:
    """Every stored image, or only those added since `since` (UTC)."""
    import cloudinary
    import cloudinary.api

    configure_cloudinary()
    urls: list[str] = []
    cursor: str | None = None
    # DO NOT drop `direction`: the default is newest first, and then `start_at`
    # returns what is OLDER than it (measured 26/12/2026).
    recent = (
        {"start_at": since.strftime("%Y-%m-%dT%H:%M:%SZ"), "direction": "asc"}
        if since
        else {}
    )
    while True:
        page = cloudinary.api.resources(
            type="upload",
            resource_type="image",
            max_results=_LIST_PAGE,
            **recent,
            **({"next_cursor": cursor} if cursor else {}),
        )
        urls += [r["secure_url"] for r in page.get("resources", [])]
        cursor = page.get("next_cursor")
        if not cursor:
            return urls


def _report_sweep(message: str) -> None:
    from app.sentry import capture_background_exception

    log.error("[R2-MIRROR] %s", message)
    capture_background_exception(RuntimeError(message), task=SWEEP_JOB_ID)


def _copy_missing(
    client: Any, urls: Iterable[str], look: FaceLookups
) -> tuple[int, int]:
    copied = failed = in_a_row = 0
    for url in urls:
        if copied + failed >= SWEEP_MAX_COPIES:
            break
        path = mirror_path(url)
        if path is None:
            continue
        try:
            if _is_done(client, path):
                continue
            legacy = any(
                _head_exists(client, f"{prefix}/{path}")
                for prefix in LEGACY_DONE_PREFIXES
            )
            if legacy and look.closed:
                continue  # it shows as it is; the next night asks
            if not (legacy and _upgrade_one(path, client, look)):
                _copy_one(url, path, client, look)
        except NoFaceAnswer:
            log.warning("[R2-MIRROR] no face answer for %s", path, exc_info=True)
            continue
        except Exception:
            log.exception("[R2-MIRROR] copy failed for %s", path)
            failed += 1
            in_a_row += 1
            if in_a_row >= SWEEP_MAX_CONSECUTIVE_FAILURES:
                break
            continue
        copied += 1
        in_a_row = 0
    return copied, failed


def list_bucket(client: Any) -> dict[str, int]:
    """Every key in the bucket with its size."""
    out: dict[str, int] = {}
    kwargs: dict[str, Any] = {"Bucket": settings.r2_images_bucket}
    while True:
        page = client.list_objects_v2(**kwargs)
        out.update({o["Key"]: int(o.get("Size", 0)) for o in page.get("Contents", [])})
        if not page.get("IsTruncated"):
            return out
        kwargs["ContinuationToken"] = page["NextContinuationToken"]


# The keys this module writes, and nothing else: a copy or a done marker, with
# the path of its original. The crop is one we make; any width and any marker
# version match, so what an older layout left behind is still cleaned up.
_OWN_KEY = re.compile(
    rf"^(?:(?:{'|'.join(map(re.escape, (*MIRROR_RATIOS, OG_RATIO)))})/w\d+|done/v\d+)"
    r"/(?P<path>v\d+/.+)$"
)


def orphan_keys(keys: Iterable[str], live_paths: set[str]) -> list[str]:
    """Our own copies whose original is no longer stored at Cloudinary
    (deleted, or an older version of a re-uploaded avatar)."""
    # DO NOT treat an unknown key as an orphan (MEH-4836): the bucket is
    # shared. On 25/12 the sweep deleted the map's background (tiles/v1/) that
    # way. A folder nobody told this module about is left alone.
    own = ((k, _OWN_KEY.match(k)) for k in keys)
    return [k for k, m in own if m and m["path"] not in live_paths]


def delete_limit(bucket_keys: int) -> int:
    """The most keys one sweep may delete: SWEEP_MAX_DELETE_KEYS, or a tenth
    of the bucket when that is more."""
    return max(SWEEP_MAX_DELETE_KEYS, bucket_keys // SWEEP_DELETE_SHARE_DIVISOR)


def sweep_missing(
    *, dry_run: bool = False, max_delete: int | None = None
) -> tuple[int, int]:
    """(copied, failed) this run. Never raises; problems go to Sentry.

    `dry_run` still copies what is missing (adding is safe) but deletes
    nothing and logs how many copies it would have deleted, and whether the
    limit would have refused them. `max_delete` replaces `delete_limit()` for
    this one call: the way out of a refusal after a person checked the
    listing (the nightly job never passes it)."""
    if not r2_configured() or not settings.cloudinary_cloud_name:
        return (0, 0)
    try:
        urls = _stored_image_urls()
        client = _client()
    except Exception as exc:
        _report_sweep(f"listing failed: {type(exc).__name__}")
        return (0, 0)
    look = FaceLookups(SWEEP_MAX_FACE_LOOKUPS)
    copied, failed = _copy_missing(client, urls, look)
    log.info("[R2-MIRROR] copied %d, failed %d", copied, failed)
    if failed:
        _report_sweep(f"{failed} image copies failed tonight")
    if look.unanswered:
        _report_sweep(f"{look.unanswered} photos got no answer about faces tonight")
    live = {p for p in map(mirror_path, urls) if p}
    try:
        keys = list_bucket(client)
        # An empty listing would read as "every copy is an orphan".
        stale = set(orphan_keys(keys, live)) if live else set()
        limit = delete_limit(len(keys)) if max_delete is None else max_delete
        if dry_run:
            log.info(
                "[R2-MIRROR] dry run: would delete %d of %d copies (limit %d)%s",
                len(stale),
                len(keys),
                limit,
                ", refused" if len(stale) > limit else "",
            )
            stale = set()
        elif len(stale) > limit:
            # DO NOT raise the cap to make this go away: read why the listing
            # came back short first (SWEEP_MAX_DELETE_KEYS above).
            _report_sweep(
                f"refused to delete {len(stale)} of {len(keys)} copies "
                f"(limit {limit}); nothing deleted"
            )
            stale = set()
        else:
            _delete_keys(client, sorted(stale))
            log.info("[R2-MIRROR] deleted %d orphan copies", len(stale))
        check_bucket_size(sum(v for k, v in keys.items() if k not in stale))
    except Exception as exc:
        _report_sweep(f"bucket cleanup failed: {type(exc).__name__}")
    return (copied, failed)


def copy_new_images() -> tuple[int, int]:
    """(copied, failed). Copies images added in the last hours that have no copy
    yet; deletes nothing. The site's own uploads are copied at once
    (schedule_mirror); this is for a photo put into Cloudinary by hand or by a
    script, which until 26/12 waited for the night. Never raises."""
    if not r2_configured() or not settings.cloudinary_cloud_name:
        return (0, 0)
    try:
        urls = _stored_image_urls(datetime.now(UTC) - NEW_IMAGES_LOOK_BACK)
        copied, failed = _copy_missing(
            _client(), urls, FaceLookups(NEW_IMAGES_MAX_FACE_LOOKUPS)
        )
    except Exception as exc:
        _report_sweep(f"hourly copy failed: {type(exc).__name__}")
        return (0, 0)
    log.info("[R2-MIRROR] hourly: copied %d, failed %d", copied, failed)
    if failed:
        _report_sweep(f"{failed} new images could not be copied")
    return (copied, failed)


# MEH-4190: R2 is free up to 10GB a month, then $0.015 per GB (Sapir asked to
# be told before it costs anything). Listing is a class A operation, about
# one per 1,000 objects, well inside the 1M a month that are free.
SIZE_ALERT_BYTES = 8 * 1024**3


def check_bucket_size(size: int) -> None:
    """Email the admin when the bucket passes 8GB."""
    from app.services.email import send_email

    gb = size / 1024**3
    log.info("[R2-MIRROR] bucket holds %.2f GB", gb)
    if size >= SIZE_ALERT_BYTES and settings.admin_email:
        send_email(
            settings.admin_email,
            f"מהמקור - התמונות ב-R2 תופסות {gb:.1f}GB מתוך 10GB החינמיים",
            f"דלי התמונות ב-Cloudflare R2 תופס {gb:.1f}GB.\n"
            "עד 10GB זה בחינם. מעבר לזה Cloudflare גובה 0.015 דולר לכל GB בחודש, "
            "כלומר כ-15 סנט לכל 10GB נוספים.\n"
            "המייל הזה נשלח פעם בלילה, כל עוד הדלי מעל 8GB.",
            kind="admin_ops_alert",
        )


@heartbeat("image-mirror-nightly", cron_monitor_config(SWEEP_CRON, timezone=SWEEP_TZ))
def run_image_mirror_sweep() -> None:
    """Copy up to 400 missing images to R2, delete orphan copies, check size,
    and keep the site's Cloudinary transformations allowed (MEH-4190). First,
    move the photos of people that are still on Cloudinary, and delete the ones
    no row uses any more (MEH-4837). Then the new business photos get their
    missing sizes (MEH-4225)."""
    from app.services.business_photos_nightly import nightly
    from app.services.people_photos_cleanup import delete_unused_people_photos
    from app.services.people_photos_move import move_people_photos

    move_people_photos()
    delete_unused_people_photos()
    nightly()
    sweep_missing()
    from app.services.cloudinary_strict import allow_site_transformations

    allow_site_transformations()


@heartbeat(
    "image-mirror-hourly", cron_monitor_config(NEW_IMAGES_CRON, timezone=SWEEP_TZ)
)
def run_new_image_copies() -> None:
    """Copy images added to Cloudinary in the last hours to R2."""
    copy_new_images()


def register_image_mirror_sweep(scheduler: Any) -> bool:
    """Nightly and hourly, production only: staging uses the same Cloudinary cloud and
    the same bucket, so one environment sweeping is enough."""
    from apscheduler.triggers.cron import CronTrigger

    from app.services.outbound_guard import is_production

    if not is_production():
        return False
    scheduler.add_job(
        run_image_mirror_sweep,
        CronTrigger.from_crontab(SWEEP_CRON, timezone=SWEEP_TZ),
        id=SWEEP_JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
    scheduler.add_job(
        run_new_image_copies,
        CronTrigger.from_crontab(NEW_IMAGES_CRON, timezone=SWEEP_TZ),
        id=NEW_IMAGES_JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
    )
    return True
