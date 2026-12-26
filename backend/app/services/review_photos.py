"""
Module:   review_photos
Purpose:  The photos on a customer review (MEH-3034): clean an uploaded photo
          (no EXIF, no GPS), ask the AI whether it may be published, and keep
          a review's photo rows in step with what its author sent.
Touches:  Anthropic (vision check, fail-open), review_photos table.
Does NOT: talk to Cloudinary (routers/upload.py stores the cleaned bytes),
          decide who may review (routers/reviews.py guards), or hide a photo
          (routers/reviews.py admin routes).
Related:  backend/app/routers/upload.py (POST /upload/review-photo),
          backend/app/routers/reviews.py (_save_review, _serialize),
          backend/app/services/image_ownership.py (own_prefixes).
History:  MEH-3034 (creation).
"""

from __future__ import annotations

import base64
import io
import logging
import threading
from typing import Any

from fastapi import HTTPException
from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import ai_fast_request_kwargs
from app.models import ProducerReview, ReviewPhoto, User
from app.services import image_ownership
from app.services.experience_moderation import _parse_response_text
from app.services.moderation_fail_open import classify_failure, report_fail_open
from app.services.moderation_schemas import REVIEW_VERDICT_SCHEMA
from app.utils.clock import utc_now

log = logging.getLogger("app.review_photos")

# The schema's cap (schemas/reviews.py). The table does not cap positions:
# a photo the admin hid keeps its row (and its position) and must not take
# one of the author's three visible places.
MAX_REVIEW_PHOTOS = 3
# Long side of the stored photo. The review shows 72px thumbs and a
# full-screen view; 1600 is enough for both, and it is what we send the AI.
MAX_SIDE = 1600
JPEG_QUALITY = 85
# Refused before decoding: a 25MP RGB frame is ~75MB in memory. Phone photos
# are 12-24MP; anything bigger is not a phone photo of a meal.
MAX_PIXELS = 25_000_000
# At most two decodes at once per process: each can hold ~75MB, and the
# route is open to any signed-in user (15/hour each).
_DECODE_SLOTS = threading.BoundedSemaphore(2)
_FORMATS = ("JPEG", "PNG", "WEBP", "GIF")

# MEH-1943 shape: the words live in he.json error.api.review_photo_rejected.
REJECTED_DETAIL = api_error_detail(
    "review_photo_rejected", "אי אפשר לפרסם את התמונה הזו. אפשר לבחור תמונה אחרת."
)


class Unreadable(ValueError):
    """Passed the magic-byte sniff, but is not an image Pillow can decode.
    The route answers with upload.py's own «only images» message."""


# Sub-folder of the author's own upload folder. A review accepts only URLs
# under it, so a photo that skipped the cleaning and the AI check (one
# uploaded through POST /upload/image) cannot be attached.
REVIEWS_SUBFOLDER = "reviews"


def folder_for(user: User) -> str:
    return f"mehamakor/u/{image_ownership.owner_key(user.id)}/{REVIEWS_SUBFOLDER}"


def strip_metadata(contents: bytes, kind: str) -> bytes | None:
    """Re-encode as a JPEG with no metadata (EXIF, GPS, XMP, ICC).

    `kind` is upload.py's magic-byte sniff. A HEIC, which Pillow cannot open,
    returns None: the caller has Cloudinary transcode it to JPEG. Every other
    kind must decode, or this raises Unreadable (a 400): no other file takes
    the Cloudinary path.

    The pixels are turned upright first (exif_transpose), so dropping the
    orientation tag does not leave a sideways photo.
    """
    if kind == "heic":
        return None
    with _DECODE_SLOTS:
        try:
            return _reencode(contents)
        except Unreadable:
            raise
        except Exception as exc:  # any decoder error is «not an image»
            raise Unreadable(str(exc)) from exc


def _reencode(contents: bytes) -> bytes:
    # Only the four kinds the sniff lets through: no other Pillow decoder
    # (EPS, FlashPix, TIFF, JPEG 2000, MPO frames) ever sees an upload.
    with Image.open(io.BytesIO(contents), formats=_FORMATS) as opened:
        w, h = opened.size  # header only, nothing decoded yet
        if w * h > MAX_PIXELS:
            raise Unreadable(f"{w}x{h}")
        # A JPEG decodes straight at 1/2, 1/4 or 1/8 scale (no-op otherwise).
        opened.draft("RGB", (MAX_SIDE, MAX_SIDE))
        opened.seek(0)  # a GIF: its first frame
        try:
            img = ImageOps.exif_transpose(opened)
        except Exception:  # a corrupt EXIF block: keep the photo, untransposed
            img = opened.copy()
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    # Pixels only, into a fresh image: no info dict rides along, so nothing
    # Pillow would write by default (a JPEG or GIF comment) reaches the file.
    clean = Image.new("RGB", img.size)
    clean.paste(img.convert("RGB"))
    out = io.BytesIO()
    clean.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    return out.getvalue()


_SYSTEM = """אתה בודק תמונות שלקוחות מצרפים לביקורת על בית עסק לאוכל באתר מהמקור.
התמונה תוצג בפומבי בדף בית העסק, מתחת לביקורת.

החזר JSON בלבד:
{"status": "APPROVED" | "FLAGGED" | "REJECTED", "reason": "..."}

APPROVED: אוכל, מוצר, אריזה, מנה, החנות או הדוכן, הזמנה שהגיעה, סדנה או אירוע אצל בית העסק. גם תמונה לא מושלמת או מטושטשת.
FLAGGED: לא קשור לאוכל אבל לא פוגע (נוף, חיית מחמד, צילום מסך תמים).
REJECTED: עירום או תוכן מיני, אלימות או דם, סמלי שנאה, מסמך או צילום מסך עם פרטים אישיים (שם, טלפון, כתובת, תעודה, קבלה עם פרטי אשראי), פנים של אדם בתקריב שהן נושא התמונה, פרסומת לעסק אחר או קישור, טקסט פוגעני על התמונה."""


def moderate_photo(client: Any, jpeg: bytes | None, url: str | None) -> str | None:
    """The AI verdict on one photo: "APPROVED" | "FLAGGED" | "REJECTED", or
    None when the check could not run (fail-open, like the review text).

    `jpeg` is the cleaned bytes when we have them; a HEIC has only its
    Cloudinary `url` (already a JPEG there), which the API fetches itself.
    """
    if client is None:
        report_fail_open("review_photo", "no_client")
        return None
    if jpeg is not None:
        source: dict[str, str] = {
            "type": "base64",
            "media_type": "image/jpeg",
            "data": base64.b64encode(jpeg).decode("ascii"),
        }
    elif url:
        source = {"type": "url", "url": url}
    else:
        return None
    truncated = False
    try:
        msg = client.messages.create(
            **ai_fast_request_kwargs(json_schema=REVIEW_VERDICT_SCHEMA),
            max_tokens=300,
            system=_SYSTEM,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"type": "image", "source": source},
                        {"type": "text", "text": "בדוק את התמונה."},
                    ],
                }
            ],
        )
        if getattr(msg, "stop_reason", None) == "refusal":
            # Same reading as the review text (routers/reviews.py): a safety
            # decline is a signal about the content, not an outage.
            return "REJECTED"
        truncated = getattr(msg, "stop_reason", None) == "max_tokens"
        raw = next(
            (b.text for b in msg.content if getattr(b, "type", None) == "text"), ""
        )
        # Same fence/prose tolerance as the review text (MEH-2335).
        data = _parse_response_text(raw)
        status = str(data.get("status", "")).upper() if isinstance(data, dict) else ""
        if status in {"APPROVED", "FLAGGED", "REJECTED"}:
            if status != "APPROVED":
                log.info("[review_photos] verdict %s: %s", status, data.get("reason"))
            return status
        report_fail_open("review_photo", "truncated" if truncated else "bad_status")
        return None
    except Exception as exc:
        log.warning("[review_photos] check failed: %s — fail-open", exc)
        report_fail_open("review_photo", classify_failure(exc, truncated=truncated))
        return None


def _public_id(url: str) -> str:
    """The asset behind a URL: a .png and a .jpg suffix, or v1 and v2 in the
    path, are the same photo. A URL that is not ours compares as itself."""
    from app.cloudinary_utils import extract_public_id

    return extract_public_id(url, bypass_reserved=True) or url


def _is_review_upload(user: User, url: str) -> bool:
    """Her own upload to our cloud (strict, image_ownership.is_own_upload),
    and in her reviews sub-folder: so it went through the cleaning and the
    AI check of POST /upload/review-photo."""
    if not image_ownership.is_own_upload(user, url):
        return False
    return _public_id(url).startswith(folder_for(user) + "/")


def _hidden_ids(db: Session, user: User) -> set[str]:
    """Every photo the admin hid on ANY review of this author: a hidden photo
    must not come back on her review of another business either."""
    rows = (
        db.query(ReviewPhoto.url)
        .join(ProducerReview, ReviewPhoto.review_id == ProducerReview.id)
        .filter(ProducerReview.user_id == user.id, ReviewPhoto.is_hidden.is_(True))
        .all()
    )
    return {_public_id(str(url)) for (url,) in rows}


def check_photos(
    db: Session, review: ProducerReview | None, user: User, urls: list[str]
) -> list[str]:
    """The URLs to keep, in order; 403 on a new URL that is not her review
    upload. Run BEFORE the review is written, so a refused photo leaves the
    text unsaved too. Photos are compared by their Cloudinary asset, not by
    the URL text: one asset sent twice is one photo, and a photo the admin
    hid never comes back, under any URL spelling or on any of her reviews.
    """
    current = list(review.photos) if review is not None else []
    hidden = _hidden_ids(db, user)
    # Her visible photos by asset, with the URL we stored for each: a photo
    # she keeps is kept under OUR URL, never the text she sent. A foreign
    # cloud or a transformation segment maps to the same asset id, and must
    # not ride in on a photo that already passed the checks.
    already = {_public_id(str(p.url)): str(p.url) for p in current if not p.is_hidden}
    wanted: list[str] = []
    seen: set[str] = set()
    for url in urls:
        pid = _public_id(url)
        if pid in seen or pid in hidden:
            continue
        if pid in already:
            url = already[pid]
        elif not _is_review_upload(user, url):
            # The site-wide words for «not your upload» (MEH-3247).
            raise HTTPException(
                status_code=403, detail=image_ownership.OWN_IMAGE_DETAIL
            )
        seen.add(pid)
        wanted.append(url)
    return wanted


def lock_review(db: Session, review: ProducerReview) -> None:
    """Take the review row FOR UPDATE and re-read its photos, so a sync and
    an admin hide on the same review run one after the other: a hide that
    lands mid-sync would otherwise be undone by the sync's rewrite."""
    locked = (
        db.query(ProducerReview)
        .filter(ProducerReview.id == review.id)
        .with_for_update()
        .first()
    )
    if locked is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("review_not_found", "ביקורת לא נמצאה"),
        )
    db.expire(review, ["photos"])


def sync_photos(
    db: Session, review: ProducerReview, user: User, urls: list[str]
) -> list[str]:
    """Make the review's VISIBLE photos exactly `urls`, in that order, and
    return the URLs it removed (the caller frees them after its commit).

    A photo the admin hid stays as it is (hidden), out of the author's reach:
    she does not see it, so she can neither send it back nor remove it, and
    it does not count toward her three. The visible rows are rewritten
    (delete, flush, insert) after the hidden ones' positions, so the unique
    (review_id, position) never sees two rows on one slot. A change on a
    hidden review stamps edited_after_hidden_at (MEH-2381), as a text edit
    does. Not committed.
    """
    lock_review(db, review)
    current = list(review.photos)
    wanted = check_photos(db, review, user, urls)
    visible = [p for p in current if not p.is_hidden]
    before = [str(p.url) for p in visible]
    if before == wanted:
        return []
    start = max((int(p.position) for p in current if p.is_hidden), default=-1) + 1
    for photo in visible:
        review.photos.remove(photo)
    db.flush()
    for offset, url in enumerate(wanted):
        review.photos.append(ReviewPhoto(url=url, position=start + offset))
    if review.is_hidden:
        review.edited_after_hidden_at = utc_now()  # type: ignore[assignment]
    kept = {_public_id(u) for u in wanted}
    return [u for u in before if _public_id(u) not in kept]


def hide_everywhere(db: Session, photo: ReviewPhoto, hidden: bool) -> None:
    """Set the hide on this photo and on every other row of the same author
    with the same Cloudinary asset: one picture attached to two of her
    reviews is hidden (or shown) on both. Not committed."""
    author_id = (
        db.query(ProducerReview.user_id)
        .filter(ProducerReview.id == photo.review_id)
        .scalar()
    )
    pid = _public_id(str(photo.url))
    rows = (
        db.query(ReviewPhoto)
        .join(ProducerReview, ReviewPhoto.review_id == ProducerReview.id)
        .filter(ProducerReview.user_id == author_id)
        .all()
    )
    for row in rows:
        if row.id == photo.id or _public_id(str(row.url)) == pid:
            row.is_hidden = hidden  # type: ignore[assignment]


def visible_count(review: ProducerReview) -> int:
    return sum(1 for p in review.photos if not p.is_hidden)


def all_urls(review: ProducerReview) -> list[str]:
    """Every photo of a review, hidden ones too: what a delete frees."""
    return [str(p.url) for p in review.photos]


def visible_urls(review: ProducerReview) -> list[str]:
    """The public photo list of one review, in order."""
    return [str(p.url) for p in review.photos if not p.is_hidden]
