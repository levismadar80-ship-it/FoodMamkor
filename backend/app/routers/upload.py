"""Image upload endpoint.

SECURITY FIX #6 (docs/SECURITY.md): the previous version trusted the client-
submitted `Content-Type` header (forgeable) and used no size limit.
This version:
  1. Enforces MAX_FILE_SIZE before anything else (5 MB)
  2. Validates the file contents by matching magic bytes — the browser's
     declared content-type is not trusted
  3. Uses a UUID for Cloudinary's public_id (not the user-supplied filename)
  4. Tells Cloudinary resource_type="image" which adds a server-side check
"""

from typing import Any
import asyncio  # MEH-2551: Cloudinary's SDK is sync — every upload runs in to_thread
import logging
import uuid
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session

from app.body_limit import FORM_LIMITS
from app.services.producer_queries import get_producer_or_404
from app.api_errors import api_error_detail
from app.auth import get_current_user, require_admin
from app.cloudinary_utils import (
    CLOUDINARY_TIMEOUT_S,
    configure_cloudinary,  # MEH-4443
    destroy_image,
)
from app.config import settings
from app.database import get_db
from app.models import Producer, Product, User
from app.rate_limit import get_real_client_ip, limiter
from app.services import day_cap  # MEH-4900
from app.services.human_check import require_human  # MEH-4467
from app.services.image_ownership import owner_key  # MEH-3247
from app.services import business_photos  # MEH-4225
from app.services import people_photos  # MEH-4837
from app.services.image_mirror import (  # MEH-4190
    DOWNLOAD_TIMEOUT_S,
    r2_configured,
    schedule_mirror,
    source_url,
)
from app.utils.db_worker import run_db_worker_for_session

log = logging.getLogger("app.upload")

router = APIRouter(prefix="/upload", tags=["upload"], form_limits=FORM_LIMITS)

MAX_FILE_SIZE = 5 * 1024 * 1024  # 5 MB — matches docs/SECURITY.md fix 6


# Magic-byte signatures for the image formats we allow. Much cheaper and
# less dependency-heavy than python-magic (which requires libmagic on the
# host). Covers the formats the frontend lets users upload; Cloudinary
# (resource_type="image") does the heavy transcode server-side.
#
# MEH-1152: HEIC/HEIF is the iPhone default (since iOS 11). It's an
# ISO-BMFF container — bytes 4-8 are b"ftyp" and bytes 8-12 carry the
# brand code. We accept the common still-image brands; Cloudinary ingests
# HEIC natively so no client/server transcode is needed here (the sniff
# gate was the only thing rejecting it).
_HEIF_BRANDS = frozenset(
    {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}
)


def _sniff_image_type(header: bytes) -> str | None:
    if len(header) < 12:
        return None
    if header.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "webp"
    if header[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    # MEH-1152: HEIC/HEIF (iPhone default) — ISO-BMFF `ftyp` box + brand.
    # Single trailing return keeps the function under PLR0911 (max 6).
    is_heif = header[4:8] == b"ftyp" and header[8:12] in _HEIF_BRANDS
    return "heic" if is_heif else None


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
ADMIN_UPLOAD_IMAGE_LIMIT = "200/hour"

# MEH-4900: every upload stores a new file, and a per-IP limit does not bound
# one account. A full gallery and a photo for each product fit in one day.
UPLOADS_PER_ACCOUNT_DAY = 200
# The open route has no account, so its count is for the whole site.
REQUEST_PHOTOS_PER_DAY = 150
DAILY_UPLOADS_DETAIL = api_error_detail(
    "owner_photo_daily", "הגעתם למספר התמונות היומי. אפשר להמשיך מחר."
)
REQUEST_PHOTOS_FULL_DETAIL = api_error_detail(
    "request_photo_full",
    "אי אפשר לצרף את התמונה היום. אפשר לשלוח את הבקשה בלעדיה.",
)


def _take_account_upload(user: User) -> None:
    if user.role != "admin" and not day_cap.take(
        "upload", UPLOADS_PER_ACCOUNT_DAY, str(user.id)
    ):
        raise HTTPException(status_code=429, detail=DAILY_UPLOADS_DETAIL)


def _mark_uploader(request: Request, user: User = Depends(get_current_user)) -> User:
    # Runs before slowapi's decorator check (decorated routes are skipped by
    # the middleware), so the key and exemptions below can read it.
    if user.role == "admin":
        request.state.admin_upload_key = f"admin-upload:{user.id}"
    return user


def _is_admin_upload(request: Request) -> bool:
    return bool(getattr(request.state, "admin_upload_key", None))


def _is_not_admin_upload(request: Request) -> bool:
    return not _is_admin_upload(request)


def _admin_upload_key(request: Request) -> str:
    return getattr(request.state, "admin_upload_key", None) or get_real_client_ip(
        request
    )


@router.post("/image", response_model=None)
@limiter.limit(UPLOAD_IMAGE_LIMIT, exempt_when=_is_admin_upload)
@limiter.limit(
    ADMIN_UPLOAD_IMAGE_LIMIT,
    key_func=_admin_upload_key,
    exempt_when=_is_not_admin_upload,
)
async def upload_image(
    request: Request,
    file: UploadFile,
    user: User = Depends(_mark_uploader),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Upload image to Cloudinary. Validates size and real content type.
    The gallery cap is NOT here: it is MAX_GALLERY_IMAGES on PUT /producers/me.
    """
    contents = await read_validated_image(
        file
    )  # MEH-3456: shared with every image route

    # MEH-3220: no gallery cap here. This endpoint also serves product photos,
    # event covers, recipes and workshops. The gallery cap is the schema's
    # MAX_GALLERY_IMAGES on PUT /producers/me (MEH-4229: one cap for the
    # owner and the admin; the free-plan cap of 3 is gone).

    _take_account_upload(user)
    return {"url": await _upload_to_own_folder(contents, user)}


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


@router.post("/avatar", response_model=None)
@limiter.limit("10/hour")
async def upload_avatar(
    request: Request,
    file: UploadFile,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Store a profile photo in our own R2 bucket (MEH-4837), as a 400px
    square with no metadata, and save it on the user. Same size cap and
    magic-byte check as /upload/image. Her previous photo is deleted.
    """
    contents = await read_validated_image(file)  # MEH-3456: one size cap, one sniff
    old_url = user.avatar_url
    url = await keep_person_photo(contents, people_photos.AVATARS, user.id)
    user.avatar_url = url  # type: ignore[assignment]
    await run_db_worker_for_session(db, db.commit)  # MEH-4715: off the event loop
    if old_url:
        await run_db_worker_for_session(
            db,
            destroy_image,
            str(old_url),
            context="upload.upload_avatar old photo",
            db=db,  # MEH-3247
        )
    return {"url": url}


@router.post("/owner-photo", response_model=None)
@limiter.limit("10/hour")
async def upload_owner_photo(
    request: Request,
    file: UploadFile,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Store the business owner's photo in our R2 bucket (MEH-1335, MEH-4839).

    Mirrors /upload/avatar: same magic-byte validation, square 400px
    crop — but writes
    `producer.owner_photo_url` (the /avatar endpoint writes
    `users.avatar_url`, the wrong table for this field). Deliberately NO
    freemium gate: the /upload/image 3-image cap is a GALLERY cap, and a
    free-plan producer with a full gallery must still be able to upload
    her owner photo — that gap is the reason this endpoint exists.
    The photo it replaces is deleted (MEH-375). Saves the URL
    atomically so the dashboard needs no separate PUT /producers/me call.
    """
    if not user.producer_id:
        raise HTTPException(status_code=403, detail="אין בית עסק משויך לחשבון")
    producer = await run_db_worker_for_session(
        db, _upload_target_or_404, db, user.producer_id
    )
    return await _store_owner_photo(file, producer, db)


@router.post("/owner-photo/{producer_id}", response_model=None)
@limiter.limit("30/hour")
async def admin_upload_owner_photo(
    request: Request,
    producer_id: UUID,
    file: UploadFile,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3338: the admin uploads the owner photo for a business she builds
    on the owner's behalf. Same validation and storage as the owner route — the business comes
    from the PATH, and only an admin reaches it (403 for anyone else, the owner
    included: she has her own route)."""
    producer = await run_db_worker_for_session(
        db, _upload_target_or_404, db, producer_id
    )
    return await _store_owner_photo(file, producer, db)


def _upload_target_or_404(db: Session, producer_id: Any) -> Producer:
    """MEH-4715: called through `run_db_worker_for_session`, so the read stays off
    the event loop of the async upload routes."""
    producer = get_producer_or_404(db, producer_id)
    return producer


async def _store_owner_photo(
    file: UploadFile, producer: Producer, db: Session
) -> dict[str, Any]:
    """Validate, store in our own R2 bucket as a 400px square (MEH-4839), save
    the URL, delete the photo it replaces.

    Moved verbatim out of `upload_owner_photo` (MEH-3338) so the owner route
    and the admin route cannot drift: one size cap, one magic-byte sniff.
    """
    contents = await read_validated_image(file)  # MEH-3456: one size cap, one sniff
    old_url = producer.owner_photo_url
    url = await keep_person_photo(contents, people_photos.OWNERS, producer.id)
    producer.owner_photo_url = url  # type: ignore[assignment]
    await run_db_worker_for_session(db, db.commit)  # MEH-4715: off the event loop
    if old_url:
        await run_db_worker_for_session(
            db,
            destroy_image,
            str(old_url),
            context="upload.owner_photo old photo",
            db=db,  # MEH-3247
        )
    return {"url": url}


@router.post("/kashrut-cert", response_model=None)
@limiter.limit("10/hour")
async def upload_kashrut_cert(
    request: Request,
    file: UploadFile,
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Upload a photo of a kashrut certificate → Cloudinary (MEH-1167).

    Mirrors /upload/owner-photo: same magic-byte sniff + 5 MB cap +
    deliberately NO freemium gate (the /upload/image 3-image cap is a
    GALLERY cap; a cert is not a gallery image — same reason owner-photo
    exists). Two intentional differences: it does NOT persist to a
    producer column (the URL rides the POST /producers/me/kashrut-request
    body), and it uses a uuid public_id + a plain width-1200 `limit` crop
    — a certificate is a document to keep readable, not a face to square-
    crop. v1 is image-only (PDF is an explicit non-goal); the sniff already
    rejects non-images.
    # REUSES: backend/app/routers/upload.py:220 (/owner-photo sniff + cap)
    """
    # MEH-3081: an admin uploads the photo a business without an account sent
    # her (POST /admin/producers/{id}/kashrut). Folder = her own owner key.
    if not user.producer_id and user.role != "admin":
        raise HTTPException(status_code=403, detail="אין בית עסק משויך לחשבון")

    contents = await read_validated_image(file)  # MEH-3456: one size cap, one sniff
    _take_account_upload(user)

    if not settings.cloudinary_cloud_name:
        return {"url": f"/placeholder-image.png?cert={uuid.uuid4().hex[:8]}"}

    try:
        import cloudinary
        import cloudinary.uploader

        configure_cloudinary()
        result = await asyncio.to_thread(
            cloudinary.uploader.upload,
            contents,
            timeout=CLOUDINARY_TIMEOUT_S,  # MEH-4443
            folder=f"mehamakor/kashrut/u/{owner_key(user.id)}",  # MEH-3247
            public_id=uuid.uuid4().hex,
            resource_type="image",
            transformation=[{"width": 1200, "crop": "limit"}],
        )
        return {"url": result["secure_url"]}
    except HTTPException:
        raise
    except Exception as e:
        log.error("Cloudinary kashrut cert upload failed: %s", e)
        raise HTTPException(
            status_code=500, detail="שגיאה בהעלאת התמונה. נסו שוב בעוד רגע"
        )


@router.post("/product-image/{product_id}", response_model=None)
@limiter.limit("60/hour")
async def admin_upload_product_image(
    request: Request,
    product_id: UUID,
    file: UploadFile,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3456: the admin uploads or replaces the photo of ANY business's
    product — a live page or an ownerless draft — from the admin edit page.

    Same validation as every other image route (read_validated_image) and the
    same storage as /upload/image (the uploader's own folder, MEH-3247). The
    product comes from the PATH and only an admin reaches it: 403 for anyone
    else, the owner included (she sets her photos through PUT
    /producers/me/products/{id}). The admin audit row is written by
    get_current_user for every admin POST (services/admin_audit.py), targeting
    `product_id`. Only this one column changes: no other product field is in
    the request.

    Any product of any business, an import draft (`is_draft`) included: the
    admin may set a photo before she approves the draft. The stored URL lives
    in the ADMIN's folder, so the owner keeps it on this product (grandfathered
    by image_ownership) but cannot reuse that URL on another product or in her
    gallery (403, MEH-3247) — she uploads her own copy for that.
    """
    # MEH-4715: every DB step of this async route runs in a thread.
    product = await run_db_worker_for_session(
        db, lambda: db.query(Product).filter(Product.id == product_id).first()
    )
    if product is None:
        raise HTTPException(status_code=404, detail="מוצר לא נמצא")
    contents = await read_validated_image(file)
    url = await _upload_to_own_folder(contents, user)
    # Same external-cleanup order as producer_me.delete_my_product (MEH-375):
    # capture the old image, commit the new one, destroy the old after commit.
    old_image_url = product.image_url
    # Read before the commit: after it the row is expired, and reading an
    # attribute would reload it on the event loop (MEH-4715).
    ids = (product.id, product.producer_id, user.id)
    product.image_url = url  # type: ignore[assignment]
    await run_db_worker_for_session(db, db.commit)
    if old_image_url and old_image_url != url:
        from app.cloudinary_utils import destroy_image

        # MEH-2551: the SDK is sync — off the event loop like every other
        # Cloudinary call in this file (this route is `async def`).
        await run_db_worker_for_session(
            db,
            destroy_image,
            old_image_url,  # type: ignore[arg-type]
            context="upload.admin_upload_product_image old image",
            db=db,  # MEH-3247: skips an asset another row still uses
        )
    log.info(
        "admin product image set: product=%s producer=%s admin=%s",
        *ids,
    )
    return {"url": url}


# MEH-3034: a customer's review photos. 3 per review; 15/hour leaves room
# for a retry or a changed mind without letting one IP fill the cloud.
REVIEW_PHOTO_LIMIT = "15/hour"
# MEH-1943 shape, the same words as this file's two older raw details.
_REVIEW_FORMAT_DETAIL = api_error_detail(
    "upload_image_format", "רק תמונות JPG/PNG/WebP/GIF/HEIC מותרות"
)
# MEH-4837: no HEIC on a photo of a person (see _clean_person_photo).
_PERSON_PHOTO_FORMAT_DETAIL = api_error_detail(
    "person_photo_format", "רק קבצי תמונה מותרים: JPG, PNG, WEBP, GIF"
)
_REVIEW_UPLOAD_FAILED_DETAIL = api_error_detail(
    "upload_failed", "שגיאה בהעלאת התמונה. נסו שוב בעוד רגע"
)


@router.post("/review-photo", response_model=None)
@limiter.limit(REVIEW_PHOTO_LIMIT)
async def upload_review_photo(
    request: Request,
    file: UploadFile,
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """MEH-3034: one photo for the author's review, before the review is sent.

    1. The shared size cap and magic-byte sniff (read_validated_image).
    2. Metadata out: re-encoded as a JPEG with no EXIF / GPS
       (review_photos.strip_metadata). A HEIC, which Pillow cannot read, is
       refused: the only way to open it was to send it to Cloudinary.
    3. The AI check, before the photo is kept: REJECTED is a 422 and nothing
       is stored. No verdict (no key, an outage) lets it through, like the
       review text.
    4. Stored in our own R2 bucket under the author's key (MEH-4837); a review
       accepts only URLs from there (review_photos.sync_photos), so this route
       is the only door.
    """
    from app.services.review_public_writes import _get_ai_client
    from app.services import review_photos

    contents = await read_validated_image(file)
    jpeg = await _clean_person_photo(contents, people_photos.REVIEWS)
    _take_account_upload(user)
    verdict = await asyncio.to_thread(
        review_photos.moderate_photo, _get_ai_client(), jpeg
    )
    if verdict == "REJECTED":
        raise HTTPException(status_code=422, detail=review_photos.REJECTED_DETAIL)
    if _no_image_store():
        return {"url": f"/placeholder-image.png?name={uuid.uuid4().hex[:8]}"}
    return {"url": await _store_person_photo(jpeg, people_photos.REVIEWS, user.id)}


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


@router.post("/person-photo/orders", response_model=None)
@limiter.limit("30/hour")
async def upload_order_photo(
    request: Request, file: UploadFile, user: User = Depends(get_current_user)
) -> dict[str, Any]:
    """MEH-4839: the buyer's photo on a custom order, sent with the order right
    after. Same size cap and magic-byte check as /upload/image, no metadata, our
    own R2 bucket. One that is never sent is deleted at night
    (people_photos_cleanup.py)."""
    contents = await read_validated_image(file)
    _take_account_upload(user)
    return {"url": await keep_person_photo(contents, people_photos.ORDERS, user.id)}


@router.post("/person-photo/consent", response_model=None)
@limiter.limit("30/hour")
async def upload_consent_screenshot(
    request: Request, file: UploadFile, user: User = Depends(require_admin)
) -> dict[str, Any]:
    """MEH-4839: the screenshot of an owner's written consent (MEH-3377), kept
    the same way; only an admin uploads one."""
    contents = await read_validated_image(file)
    return {"url": await keep_person_photo(contents, people_photos.CONSENT, user.id)}


async def _store_clean_photo(contents: bytes, folder: str) -> str:
    # REUSES: _upload_to_own_folder above — same config, UUID public_id,
    # resource_type="image"; the folder and format="jpg" differ.
    # MEH-4399: sample-page request photos. Review photos used it until
    # MEH-4837 moved them to R2 (_store_person_photo).
    from app.services import review_photos

    if not settings.cloudinary_cloud_name:
        return f"/placeholder-image.png?name={uuid.uuid4().hex[:8]}"
    try:
        import cloudinary
        import cloudinary.uploader

        configure_cloudinary()
        result = await asyncio.to_thread(
            cloudinary.uploader.upload,
            contents,
            timeout=CLOUDINARY_TIMEOUT_S,  # MEH-4443
            folder=folder,
            public_id=uuid.uuid4().hex,
            resource_type="image",
            format="jpg",
            transformation=[{"width": review_photos.MAX_SIDE, "crop": "limit"}],
        )
        return str(result["secure_url"])
    except Exception as e:
        log.error("Cloudinary photo upload failed (%s): %s", folder, e)
        raise HTTPException(status_code=500, detail=_REVIEW_UPLOAD_FAILED_DETAIL)


# MEH-4399: a business asking for a sample page (/recommend?mine=1) has no
# account, so this is the one upload route without login. Bounded by the IP
# limit below, the 5 MB cap and the magic bytes; 3 photos a request plus a
# retry or two. Nothing uploaded here is shown on the site: only the admin
# sees the URLs, in the lead's notes, so there is no AI check (and no cost).
REQUEST_PHOTO_LIMIT = "10/hour"


@router.post("/request-photo", response_model=None)
@limiter.limit(REQUEST_PHOTO_LIMIT)
async def upload_request_photo(request: Request, file: UploadFile) -> dict[str, Any]:
    """One photo for a sample-page request, before the request is sent.

    The same cleaning as a review photo (size cap, magic bytes, EXIF and GPS
    out, HEIC to JPEG by Cloudinary), stored under a fresh UUID in the
    requests folder. POST /business-suggestions accepts only URLs from there
    (request_photos.is_request_photo).
    """
    from app.services import request_photos, review_photos

    await asyncio.to_thread(require_human, request, "request_photo")
    contents = await read_validated_image(file)
    kind = _sniff_image_type(contents[:32]) or ""
    try:
        jpeg = await asyncio.to_thread(review_photos.strip_metadata, contents, kind)
    except review_photos.Unreadable:
        raise HTTPException(status_code=400, detail=_REVIEW_FORMAT_DETAIL)
    if not day_cap.take("request-photo", REQUEST_PHOTOS_PER_DAY):
        raise HTTPException(status_code=429, detail=REQUEST_PHOTOS_FULL_DETAIL)
    url = await _store_clean_photo(
        jpeg if jpeg is not None else contents, request_photos.REQUEST_FOLDER
    )
    return {"url": url}
