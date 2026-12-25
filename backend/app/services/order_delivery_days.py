"""
Module:   services/order_delivery_days.py
Purpose:  MEH-4207: which delivery slots reach the buyer's city. A city in a
          zone with hours of its own gets only those; any other city gets the
          shared delivery hours on the days its delivery_areas row names (all
          of them when the row names none, or when the city has no row).
Touches:  delivery_areas (read).
Related:  services/order_places.py expand_to_points (the same «own hours
          win» rule for pickup points) · frontend/lib/order-delivery-days.js
          deliverySlotsForCity (the form's copy of this rule).
Does NOT: price the delivery or refuse an unserved city
          (product_order_delivery.quote).
History:  MEH-4207 (creation).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.data.cities import canonical_city, city_key
from app.models.models import DeliveryArea
from app.schemas.schemas import DELIVERY_DAYS
from app.services.next_handover import Cutoff, row_cutoff
from app.services.order_cutoffs import cutoff_passed
from app.services.product_order_slots import Slot
from app.utils.clock import ISRAEL_TZ
from app.models.utc_datetime import as_utc


# An api_error_detail, not a bare sentence (MEH-1943): the copy lives in
# frontend/messages/*.json under error.api.order_slot_not_for_city.
NOT_FOR_CITY_DETAIL = api_error_detail(
    "order_slot_not_for_city",
    "במועד שנבחר אין משלוח לעיר הזו. צריך לבחור מועד אחר",
)


@dataclass(frozen=True)
class CityDays:
    """The buyer's city as the delivery rules see it."""

    zone: str | None
    days: frozenset[int]  # Sunday 0 … Saturday 6; empty = every day
    cutoff: Cutoff | None = None  # «מקבלים הזמנות עד» of its zone


def _city_match_key(city: str | None) -> str:
    """The comparison form of a city: its alias folded, then quotes, dashes,
    «קריית» and case evened out (the form's cityMatchKey does the same)."""
    return city_key(canonical_city(city))


def city_days(db: Session, producer_id: Any, city: str | None) -> CityDays:
    """The zone and delivery weekdays of `city` (canonical or not) at one
    business. A city with no delivery_areas row has neither."""
    wanted = _city_match_key(city)
    if not wanted:
        return CityDays(zone=None, days=frozenset())
    rows = db.query(DeliveryArea).filter(DeliveryArea.producer_id == producer_id).all()
    row = next((a for a in rows if _city_match_key(str(a.city)) == wanted), None)
    if row is None:
        return CityDays(zone=None, days=frozenset())
    # A row saved before delivery_days has only delivery_day (DeliveryAreaOut
    # sends the form the same fallback).
    stored: Any = row.delivery_days or ([row.delivery_day] if row.delivery_day else [])
    zone: Any = row.zone_name
    days = frozenset(DELIVERY_DAYS.index(d) for d in stored if d in DELIVERY_DAYS)
    cutoff = row_cutoff(row.order_cutoff_day, row.order_cutoff_time)  # type: ignore[arg-type]
    return CityDays(zone=str(zone) if zone else None, days=days, cutoff=cutoff)


def _weekday(slot: Slot) -> int:
    """The slot's Israel weekday, Sunday 0 (DELIVERY_DAYS order)."""
    local = as_utc(slot.start).astimezone(ISRAEL_TZ)
    return (local.weekday() + 1) % 7


def fits(slot: Slot, city: CityDays, zones_with_hours: set[str]) -> bool:
    """Whether a delivery slot reaches the city. Pickup slots always fit."""
    if slot.fulfilment != "delivery":
        return True
    if slot.zone_name:
        return slot.zone_name == city.zone
    if city.zone and city.zone in zones_with_hours:
        return False  # the zone's own hours win, as a point's do
    return not city.days or _weekday(slot) in city.days


def for_city(slots: list[Slot], city: CityDays, now_utc: datetime) -> list[Slot]:
    """The slots a buyer in `city` may pick at `now_utc`: at shared hours the
    city's own order cutoff still counts."""
    zones = {s.zone_name for s in slots if s.fulfilment == "delivery" and s.zone_name}
    return [
        s
        for s in slots
        if fits(s, city, zones)
        and not (s.fulfilment == "delivery" and cutoff_passed(s, city.cutoff, now_utc))
    ]
