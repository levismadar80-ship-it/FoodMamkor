"""
Module:   image_mirror
Purpose:  Keep a copy of every uploaded Cloudinary image in Cloudflare R2, in
          the site's fixed crops and widths (WebP), so the site can show it from
          img.mehamakor.co.il and Cloudinary stops serving each view.
Touches:  res.cloudinary.com (one download of the stored image), Cloudflare R2
          (S3 API PutObject / HeadObject).
Does NOT: upload to Cloudinary (routers/upload.py does), decide which URL the
          site shows (frontend/lib/cloudinary.js does), or serve images
          (infra/cloudflare/image-cache/worker.js does, falling back to a
          redirect to Cloudinary when a copy is missing).
Related:  backend/app/config.py (r2_* settings), backend/scripts/mirror_images_to_r2.py
          (one-off copy of the existing images).
History:  MEH-4190 (creation): Cloudinary's AUP §4.2 forbids a cache in front
          of it on the Free plan, so images are copied out once instead.
"""

import asyncio
import io
import logging
import re
import threading
from typing import Any

import httpx
from PIL import Image, ImageOps

from app.config import settings
from app.services.job_heartbeat import cron_monitor_config, heartbeat

log = logging.getLogger(__name__)

# MEH-4190: the crops and widths the site asks for (frontend/lib/cloudinary.js
# picks the smallest width at least as wide as the slot, and maps
# IMAGE_RATIOS to these names). "o" is the uncropped image. Crops are centred;
# Cloudinary's g_auto subject detection is not reproduced.
MIRROR_RATIOS: dict[str, tuple[int, int] | None] = {
    "4x3": (4, 3),
    "16x10": (16, 10),
    "1x1": (1, 1),
    "16x9": (16, 9),
    "o": None,  # written last: its widest copy marks a finished image
}
MIRROR_WIDTHS: tuple[int, ...] = (320, 640, 1200)
# Uploads are capped at 1200 (routers/upload.py `crop: limit`); only a wider
# site image (the home hero) also gets this width, for the wide shapes only.
WIDE_WIDTH = 1920
WIDE_RATIOS = ("16x9", "o")
WEBP_QUALITY = 80
# DO NOT shorten — the key carries the Cloudinary version, so a changed image
# gets a new key and a cached old copy can never be shown in its place.
IMMUTABLE = "public, max-age=31536000, immutable"
DOWNLOAD_TIMEOUT_S = 20

# Only our own cloud, plain stored images (no transformation in the path).
_PLAIN_UPLOAD = re.compile(
    r"^https://res\.cloudinary\.com/(?P<cloud>[a-z0-9_-]+)/image/upload/"
    r"(?P<rest>v\d+/[^?#]+\.(?:jpe?g|png|webp|gif|heic|heif|avif))$",
    re.IGNORECASE,
)

# Strong references to running fire-and-forget copies, so the event loop does
# not garbage-collect one half way (asyncio docs, create_task).
_pending: set["asyncio.Task[Any]"] = set()


def r2_configured() -> bool:
    return all(
        (
            settings.r2_account_id,
            settings.r2_access_key_id,
            settings.r2_secret_access_key,
            settings.r2_bucket,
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
    # DO NOT copy kashrut certificates — they are shown only through
    # services/kashrut_cert_proxy.py (MEH-3247), never as public images.
    if "/mehamakor/kashrut/" in f"/{rest}":
        return None
    return rest


def mirror_key(ratio: str, width: int, path: str) -> str:
    return f"{ratio}/w{width}/{path}"


DONE_KEY_RATIO = "o"
DONE_KEY_WIDTH = MIRROR_WIDTHS[-1]


def _source_url(url: str, path: str) -> str:
    # HEIC/AVIF are not decoded by Pillow here, so Cloudinary hands those over
    # as JPEG: one transformation, once per image.
    if path.lower().rsplit(".", 1)[-1] in {"heic", "heif", "avif"}:
        return url.replace("/image/upload/", "/image/upload/f_jpg,q_95/", 1)
    return url


def _crop_to(img: Image.Image, ratio: tuple[int, int] | None) -> Image.Image:
    """The largest centred box of this ratio (c_fill without g_auto)."""
    if ratio is None:
        return img
    rw, rh = ratio
    w, h = img.size
    if w * rh > h * rw:  # too wide: trim the sides
        nw = h * rw // rh
        left = (w - nw) // 2
        return img.crop((left, 0, left + nw, h))
    nh = w * rh // rw  # too tall: trim top and bottom
    top = (h - nh) // 2
    return img.crop((0, top, w, top + nh))


def _widths_for(name: str, source_width: int) -> tuple[int, ...]:
    if name in WIDE_RATIOS and source_width > MIRROR_WIDTHS[-1]:
        return (*MIRROR_WIDTHS, WIDE_WIDTH)
    return MIRROR_WIDTHS


def _webp(img: Image.Image, width: int) -> bytes:
    copy = img.copy()
    if copy.width > width:  # never upscale: the browser stretches a small one
        copy.thumbnail((width, 10 * width), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    copy.save(buf, "WEBP", quality=WEBP_QUALITY, method=4)
    return buf.getvalue()


def render_variants(source: bytes) -> dict[tuple[str, int], bytes]:
    """One WebP per (crop, width), in MIRROR_RATIOS order ("o" last)."""
    with Image.open(io.BytesIO(source)) as opened:
        img = ImageOps.exif_transpose(opened)
        img = img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB")
        out: dict[tuple[str, int], bytes] = {}
        for name, ratio in MIRROR_RATIOS.items():
            cropped = _crop_to(img, ratio)
            for width in _widths_for(name, img.width):
                out[(name, width)] = _webp(cropped, width)
        return out


def _client() -> Any:
    import boto3  # imported lazily: only a configured server pays for it

    return boto3.client(
        "s3",
        endpoint_url=f"https://{settings.r2_account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=settings.r2_access_key_id,
        aws_secret_access_key=settings.r2_secret_access_key,
        region_name="auto",
    )


def _already_mirrored(client: Any, path: str) -> bool:
    try:
        client.head_object(
            Bucket=settings.r2_bucket,
            Key=mirror_key(DONE_KEY_RATIO, DONE_KEY_WIDTH, path),
        )
        return True
    except Exception:
        return False


def mirror_image(url: str, client: Any = None, skip_existing: bool = False) -> bool:
    """Copy one image to R2. True when every width was written.

    Never raises: a failed copy only means the Worker redirects that image to
    Cloudinary, as it did before (fail-open, like the AI features).
    """
    path = mirror_path(url)
    if path is None or not r2_configured():
        return False
    try:
        client = client or _client()
        if skip_existing and _already_mirrored(client, path):
            return True
        resp = httpx.get(_source_url(url, path), timeout=DOWNLOAD_TIMEOUT_S)
        resp.raise_for_status()
        for (ratio, width), body in render_variants(resp.content).items():
            client.put_object(
                Bucket=settings.r2_bucket,
                Key=mirror_key(ratio, width, path),
                Body=body,
                ContentType="image/webp",
                CacheControl=IMMUTABLE,
            )
        return True
    except Exception:
        log.exception("R2 mirror failed for %s", path)
        return False


def schedule_mirror(url: str | None) -> None:
    """Fire-and-forget copy after an upload; the response does not wait."""
    if not url or mirror_path(url) is None or not r2_configured():
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        # Called from sync code (a threadpool route): a daemon thread, so the
        # caller (e.g. a Google sign-in) does not wait for the copy.
        threading.Thread(target=mirror_image, args=(url,), daemon=True).start()
        return
    task = loop.create_task(asyncio.to_thread(mirror_image, url))
    _pending.add(task)
    task.add_done_callback(_pending.discard)


# MEH-4190: nightly sweep. Copies every stored image that has no copy yet:
# the first run is the one-off copy of the existing images, later runs catch
# an upload whose fire-and-forget copy failed. A HEAD per image (R2 class B,
# 10M a month free) decides; only missing images are downloaded.
SWEEP_JOB_ID = "meh_4190_image_mirror_sweep"
SWEEP_CRON = "30 3 * * *"
SWEEP_TZ = "Asia/Jerusalem"
_LIST_PAGE = 500


def _stored_image_urls() -> list[str]:
    import cloudinary
    import cloudinary.api

    cloudinary.config(
        cloud_name=settings.cloudinary_cloud_name,
        api_key=settings.cloudinary_api_key,
        api_secret=settings.cloudinary_api_secret,
    )
    urls: list[str] = []
    cursor: str | None = None
    while True:
        page = cloudinary.api.resources(
            type="upload",
            resource_type="image",
            max_results=_LIST_PAGE,
            **({"next_cursor": cursor} if cursor else {}),
        )
        urls += [r["secure_url"] for r in page.get("resources", [])]
        cursor = page.get("next_cursor")
        if not cursor:
            return urls


def sweep_missing() -> tuple[int, int]:
    """(copied or already there, failed). Never raises."""
    if not r2_configured() or not settings.cloudinary_cloud_name:
        return (0, 0)
    try:
        urls = [u for u in _stored_image_urls() if mirror_path(u)]
        client = _client()
    except Exception:
        log.exception("[R2-MIRROR] listing failed")
        return (0, 0)
    ok = sum(mirror_image(u, client=client, skip_existing=True) for u in urls)
    log.info("[R2-MIRROR] %d of %d images in R2", ok, len(urls))
    check_bucket_size(client)
    return (ok, len(urls) - ok)


# MEH-4190: R2 is free up to 10GB a month, then $0.015 per GB (Sapir asked to
# be told before it costs anything). Listing is a class A operation, about
# one per 1,000 objects, well inside the 1M a month that are free.
SIZE_ALERT_BYTES = 8 * 1024**3


def bucket_bytes(client: Any) -> int:
    total = 0
    kwargs: dict[str, Any] = {"Bucket": settings.r2_bucket}
    while True:
        page = client.list_objects_v2(**kwargs)
        total += sum(int(o.get("Size", 0)) for o in page.get("Contents", []))
        if not page.get("IsTruncated"):
            return total
        kwargs["ContinuationToken"] = page["NextContinuationToken"]


def check_bucket_size(client: Any) -> int | None:
    """Email the admin when the bucket passes 8GB. Never raises."""
    from app.services.email import send_email

    try:
        size = bucket_bytes(client)
    except Exception:
        log.exception("[R2-MIRROR] size read failed")
        return None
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
        )
    return size


@heartbeat("image-mirror-nightly", cron_monitor_config(SWEEP_CRON, timezone=SWEEP_TZ))
def run_image_mirror_sweep() -> None:
    """The nightly job."""
    sweep_missing()


def register_image_mirror_sweep(scheduler: Any) -> bool:
    """Nightly, production only: staging uses the same Cloudinary cloud and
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
    return True
