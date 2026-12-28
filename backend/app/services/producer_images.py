"""
Module:   producer_images
Purpose:  The one answer to "which of this business's photos stands for it"
          on a card, a row or a share preview: the first non-blank entry of
          `producers.images`, trimmed, or None (`first_image`); and which
          one a photo-less EVENT shows on every surface
          (`event_fallback_image`, a non-cover photo by the event's week).
Does NOT: pick an item's OWN photo (event / experience `image_url`) — the
          caller tries that first and falls back to this; does not touch
          Cloudinary or validate URLs (`schemas.py` `_image_url_validator`).
Related:  backend/app/routers/events.py (owner_image_url),
          backend/app/routers/experiences.py (owner_image_url),
          backend/app/routers/group_buys.py (producer_image_url),
          backend/app/services/rescue_reads.py (producer.image_url),
          scripts/checks/first-image-guard.sh (no second copy).
History:  MEH-3892 (event rows on the owner's page showed an icon);
          MEH-3894 (one helper; `(images or [None])[0]` handed a blank
          first entry to the card as its photo);
          event_fallback_image: the business page rotated its gallery over
          photo-less event rows in the browser while the event page showed
          the cover, so tapping a row opened a different photo. The pick now
          lives here, once, and every surface reads it from the API.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date


def first_image(images: Iterable[str | None] | None) -> str | None:
    """First non-blank photo URL, stripped; None when there is none."""
    photos = _photo_urls(images)
    return photos[0] if photos else None


def _photo_urls(images: Iterable[str | None] | None) -> list[str]:
    """Non-blank photo URLs, stripped, in order."""
    return [u.strip() for u in (images or ()) if u and u.strip()]


def event_fallback_image(
    images: Iterable[str | None] | None, event_date: date | None
) -> str | None:
    """The photo a photo-less event shows on EVERY surface: its row on the
    business page, the events list, the home card and the event page.

    The cover (the first photo) already heads the business page, so with two
    or more photos the pick comes from the others. It is chosen by the
    event's week, so a weekly event's consecutive dates get consecutive
    photos (a weekly event reads as four rows, not one row four times,
    MEH-3892), and the same event always gets the same photo, wherever it is
    shown. One photo → that one. None → None.
    """
    photos = _photo_urls(images)
    if not photos:
        return None
    pool = photos[1:] if len(photos) > 1 else photos
    if event_date is None:
        return pool[0]
    return pool[(event_date.toordinal() // 7) % len(pool)]
