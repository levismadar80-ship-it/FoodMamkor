"""
Module:   services/order_places.py
Purpose:  The place of an order slot (MEH-4180): which pickup point or
          delivery zone a slot and an order belong to, the points the order
          menu lists, and the text kept on the order so a deleted point
          still reads.
Touches:  producer_locations (read), product_orders.place_label (via caller).
Related:  services/product_order_slots.py (Slot.location_id / zone_name),
          routers/product_order_offer.py _check_places (MEH-4172 writes).
Does NOT: decide which slots are offered (product_order_menu.offered_slots).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.catalog import ProducerLocation
from app.services.group_buy_pickup_place import location_out
from app.services.product_order_slots import Slot

# product_orders.place_label is String(255).
PLACE_LABEL_MAX = 255


def point_text(point: ProducerLocation) -> str:
    """«label, address, city» without blanks or repeats, as one line. The
    street only for an `exact` point: a home business that keeps her street
    off the site keeps it off the order too (views.pickup_address)."""
    street = point.address if point.location_precision == "exact" else None
    parts: list[str] = []
    for value in (point.label, street, point.city):
        text = (value or "").strip()
        if text and text not in parts:
            parts.append(text)
    return ", ".join(parts)[:PLACE_LABEL_MAX]


def menu_points(
    db: Session, producer_id: Any, slots: list[Slot]
) -> list[dict[str, Any]]:
    """The business's pickup points that the offered slots use, for the order
    form's chooser. Ordered by label so the list reads the same every time."""
    wanted = {slot.location_id for slot in slots if slot.location_id is not None}
    if not wanted:
        return []
    rows = (
        db.query(ProducerLocation)
        .filter(
            ProducerLocation.producer_id == producer_id,
            ProducerLocation.id.in_(wanted),
        )
        .all()
    )
    rows.sort(key=lambda p: (point_text(p), str(p.id)))
    # location_out keeps an `approximate` point's street off the public menu.
    keys = ("id", "label", "city", "address")
    return [{k: out[k] for k in keys} for out in map(location_out, rows) if out]


def choose_slot(
    slots: list[Slot],
    start: Any,
    fulfilment: str,
    location_id: UUID | None,
    zone_name: str | None,
) -> tuple[Slot | None, bool]:
    """The offered slot an order asks for, and whether its place is known.

    A request that names a place must match it. One that names none (a form
    from before MEH-4180, a weekly repeat made before it) matches by time
    and kind; the place is known only when every matching slot shares one.
    """
    same_time = [s for s in slots if s.start == start and s.fulfilment == fulfilment]
    if location_id is not None or zone_name is not None:
        for slot in same_time:
            if slot.location_id == location_id and slot.zone_name == zone_name:
                return slot, True
        return None, False
    if not same_time:
        return None, False
    places = {slot.place() for slot in same_time}
    return same_time[0], len(places) == 1


def same_place(slot: Slot, order: Any) -> bool:
    """Whether a slot is at the order's own place. An order with no place
    stored (before MEH-4180, or two places at one hour) fits any slot."""
    location_id = getattr(order, "pickup_location_id", None)
    zone_name = getattr(order, "delivery_zone_name", None)
    if location_id is None and zone_name is None:
        return True
    return slot.location_id == location_id and slot.zone_name == zone_name


def order_place(
    db: Session, producer_id: Any, slot: Slot, known: bool
) -> dict[str, Any]:
    """The place columns written on a new order."""
    if not known:
        return {
            "pickup_location_id": None,
            "delivery_zone_name": None,
            "place_label": None,
        }
    label = None
    if slot.location_id is not None:
        point = (
            db.query(ProducerLocation)
            .filter(
                ProducerLocation.id == slot.location_id,
                ProducerLocation.producer_id == producer_id,
            )
            .first()
        )
        label = point_text(point) if point is not None else None
    elif slot.zone_name:
        label = slot.zone_name
    return {
        "pickup_location_id": slot.location_id,
        "delivery_zone_name": slot.zone_name,
        "place_label": label or None,
    }
