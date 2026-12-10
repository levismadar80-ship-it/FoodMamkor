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
import json
import logging
from typing import Any

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import ai_fast_request_kwargs
from app.models import ProducerReview, ReviewPhoto, User
from app.services import image_ownership
from app.services.moderation_fail_open import classify_failure, report_fail_open
from app.services.moderation_schemas import REVIEW_VERDICT_SCHEMA

log = logging.getLogger("app.review_photos")

# The schema's cap (schemas/reviews.py) and the table's CHECK agree on it.
MAX_REVIEW_PHOTOS = 3
# Long side of the stored photo. The review shows 72px thumbs and a
# full-screen view; 1600 is enough for both, and it is what we send the AI.
MAX_SIDE = 1600
JPEG_QUALITY = 85
# Pillow's own bomb guard raises above 2x this; we refuse before decoding.
MAX_PIXELS = 50_000_000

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


def strip_metadata(contents: bytes) -> bytes | None:
    """Re-encode as a JPEG with no metadata (EXIF, GPS, XMP, ICC).

    The pixels are turned upright first (exif_transpose), so dropping the
    orientation tag does not leave a sideways photo. Returns None for a
    format Pillow cannot open (HEIC): the caller has Cloudinary transcode it,
    which strips metadata on any transformation. Raises 400 for a file that
    passed the magic-byte sniff but is not a readable image (Unreadable).
    """
    try:
        opened = Image.open(io.BytesIO(contents))
    except UnidentifiedImageError:
        return None  # HEIC and friends: transcoded by Cloudinary instead
    except (Image.DecompressionBombError, OSError) as exc:
        raise Unreadable(str(exc)) from exc
    with opened:
        w, h = opened.size  # header only, nothing decoded yet
        if w * h > MAX_PIXELS:
            raise Unreadable(f"{w}x{h}")
        try:
            opened.seek(0)  # a GIF: its first frame
            img = ImageOps.exif_transpose(opened).convert("RGB")
        except (OSError, ValueError) as exc:
            raise Unreadable(str(exc)) from exc
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    # No exif=, no icc_profile=: Pillow writes none of them unless asked.
    img.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    return out.getvalue()


_SYSTEM = """אתה בודק תמונות שלקוחות מצרפים לביקורת על בית עסק לאוכל באתר מהמקור.
התמונה תוצג בפומבי בדף בית העסק, מתחת לביקורת.

החזר JSON בלבד:
{"status": "APPROVED" | "FLAGGED" | "REJECTED", "reason": "..."}

APPROVED: אוכל, מוצר, אריזה, מנה, החנות או הדוכן, הזמנה שהגיעה. גם תמונה לא מושלמת או מטושטשת.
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
        data = json.loads(raw)
        status = str(data.get("status", "")).upper() if isinstance(data, dict) else ""
        if status in {"APPROVED", "FLAGGED", "REJECTED"}:
            return status
        report_fail_open("review_photo", "truncated" if truncated else "bad_status")
        return None
    except Exception as exc:
        log.warning("[review_photos] check failed: %s — fail-open", exc)
        report_fail_open("review_photo", classify_failure(exc, truncated=truncated))
        return None


def _is_review_upload(user: User, url: str) -> bool:
    """Her own upload to our cloud (strict, image_ownership.is_own_upload),
    and in her reviews sub-folder: so it went through the cleaning and the
    AI check of POST /upload/review-photo."""
    if not image_ownership.is_own_upload(user, url):
        return False
    from app.cloudinary_utils import extract_public_id

    pid = extract_public_id(url, bypass_reserved=True) or ""
    return pid.startswith(folder_for(user) + "/")


def check_photos(
    review: ProducerReview | None, user: User, urls: list[str]
) -> list[str]:
    """The URLs to keep, in order; 403 on a new URL that is not her review
    upload. Run BEFORE the review is written, so a refused photo leaves the
    text unsaved too. A URL sent twice is one photo; a photo the admin hid
    never comes back through an edit."""
    current = list(review.photos) if review is not None else []
    hidden = {p.url for p in current if p.is_hidden}
    already = {p.url for p in current if not p.is_hidden}
    wanted = [u for u in dict.fromkeys(urls) if u not in hidden]
    for url in wanted:
        if url not in already and not _is_review_upload(user, url):
            # The site-wide words for «not your upload» (MEH-3247).
            raise HTTPException(
                status_code=403, detail=image_ownership.OWN_IMAGE_DETAIL
            )
    return wanted


def sync_photos(
    db: Session, review: ProducerReview, user: User, urls: list[str]
) -> None:
    """Make the review's VISIBLE photos exactly `urls`, in that order.

    A photo the admin hid stays as it is (hidden), out of the author's reach:
    she does not see it, so she can neither send it back nor remove it, and
    it keeps its slot. A URL already on the review is kept without a check;
    a new one must be her own review upload (403 otherwise). The visible
    rows are rewritten (delete, flush, insert) so the unique
    (review_id, position) never sees two rows on one slot. Not committed.
    """
    current = list(review.photos)
    hidden = [p for p in current if p.is_hidden]
    wanted = check_photos(review, user, urls)
    taken = {int(p.position) for p in hidden}
    free = [n for n in range(MAX_REVIEW_PHOTOS) if n not in taken]
    for photo in current:
        if not photo.is_hidden:
            review.photos.remove(photo)
    db.flush()
    for url, position in zip(wanted, free, strict=False):
        review.photos.append(ReviewPhoto(url=url, position=position))


def visible_urls(review: ProducerReview) -> list[str]:
    """The public photo list of one review, in order."""
    return [str(p.url) for p in review.photos if not p.is_hidden]
