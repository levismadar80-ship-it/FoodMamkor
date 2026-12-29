"""
Module:   group_buy_pickup_place
Purpose:  The branch a group buy is picked up from (MEH-3610): check that a
          chosen branch is the business's own, and render it as public as the
          business made it.
Touches:  producer_locations (read only)
Does NOT: decide the pickup time (group_buy_pickup_text) or send anything.
Related:  app/services/product_order_views.py:91 pickup_address (the same
          exact / approximate rule); app/services/rescue_writes.py:185 (the
          bag's own-branch check)
History:  MEH-3610 (creation)
"""

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.data.site_languages import DEFAULT_LANGUAGE
from app.models.models import GroupBuy, ProducerLocation
from app.services.address_line import address_line, label_names_city  # MEH-3959
from app.services.buyer_language import (
    Worded,
    booking_words,
    in_every_language,
    words_in,
)
from app.services.group_buy_pickup_text import is_delivery_only, pickup_lines
from app.api_errors import api_error_detail

LOCATION_NOT_FOUND = "נקודת האיסוף לא נמצאה"


def own_location(
    db: Session, producer_id: Any, location_id: UUID | None
) -> UUID | None:
    """The id back when it is this business's branch; None stays None.
    Another business's branch answers the same 404 as a missing one, so an id
    never tells whose it is (IDOR)."""
    if location_id is None:
        return None
    found = (
        db.query(ProducerLocation.id)
        .filter(
            ProducerLocation.id == location_id,
            ProducerLocation.producer_id == producer_id,
        )
        .first()
    )
    if found is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("pickup_point_not_found", LOCATION_NOT_FOUND),
        )
    return location_id


def location_out(loc: ProducerLocation | None) -> dict[str, Any] | None:
    """An `approximate` branch keeps its street and pin off the page: the city
    and its label only (MEH-829, as pickup_address does for an order)."""
    if loc is None:
        return None
    exact = loc.location_precision == "exact"
    return {
        "id": loc.id,
        "label": loc.label,
        "city": loc.city,
        "address": loc.address if exact else None,
        "lat": loc.lat if exact else None,
        "lng": loc.lng if exact else None,
    }


def place_line(loc: ProducerLocation | None, locale: str = DEFAULT_LANGUAGE) -> str:
    """«איפה: הסניף בכרמל, הרצל 5, חיפה\\n» for an email body, as public
    as location_out; "" without a branch."""
    out = location_out(loc)
    if out is None:
        return ""
    # MEH-4467: «הסניף בחיפה» already says the city.
    city = None if label_names_city(out["label"], out["city"]) else out["city"]
    where = words_in(locale).town(address_line(out["address"], city))
    text = ", ".join(p for p in (out["label"], where) if p)
    # Free text from the business: one line in a plain-text body.
    text = " ".join(text.split())
    return str(booking_words(locale).WHERE.format(place=text)) if text else ""


def pickup_text(gb: GroupBuy) -> Worded:
    """The pickup lines of the group, ready in each language a member may read:
    read now, while the Session is open."""
    return in_every_language(lambda locale: _pickup_text(gb, locale))


def _pickup_text(gb: GroupBuy, locale: str) -> str:
    # MEH-3610: the branch first, then the time and the notes. A
    # delivery-only group names no branch (same rule as the page).
    place = (
        ""
        if is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note)  # type: ignore[arg-type]
        else place_line(gb.pickup_location, locale)
    )
    return place + pickup_lines(
        gb.pickup_starts_at,  # type: ignore[arg-type]
        gb.pickup_ends_at,  # type: ignore[arg-type]
        gb.pickup_note,  # type: ignore[arg-type]
        gb.delivery_note,  # type: ignore[arg-type]
        booking_words(locale),
    )
