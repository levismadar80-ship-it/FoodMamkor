# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (Refs MEH-4467)
"""
Module:   services/order_cutoffs.py
Purpose:  «מקבלים הזמנות עד» of a pickup point or a delivery zone, applied to
          the times a site order may pick. The business page already told
          customers «מזמינים עד יום רביעי 15:00» while the order form went on
          selling Thursday after it.
Touches:  producer_locations (read), producers.delivery_zones (read).
Related:  services/next_handover.py (the one rule: a date is open until the
          latest cutoff on or before it) · services/order_delivery_days.py
          (a city of a zone with no hours of its own) ·
          services/product_order_menu.py and order_date_filter.py (callers) ·
          frontend/lib/next-delivery.js cutoffPassed (the same rule in the
          form; tests/fixtures/order_cutoff_cases.json holds both).
Does NOT: read the business's phone hours (producers.order_window): those say
          when she answers, not when the form closes. Does NOT bind the
          business proposing a new time, nor «משלוח לכל הארץ» days.
History:  Refs MEH-4467 (creation).
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.models.catalog import ProducerLocation
from app.models.utc_datetime import as_utc
from app.services.next_handover import Cutoff, open_until, row_cutoff
from app.services.product_order_slots import Slot
from app.utils.clock import ISRAEL_TZ

# {point id or zone name: its cutoff}, only for places that state one.
PlaceCutoffs = dict[Any, Cutoff]


def cutoff_passed(slot: Slot, cutoff: Cutoff | None, now_utc: datetime) -> bool:
    """Whether orders for this slot's day are already closed."""
    if cutoff is None:
        return False
    day = as_utc(slot.start).astimezone(ISRAEL_TZ).date()
    return open_until(day, cutoff) <= as_utc(now_utc)


def place_cutoffs(db: Session, producers: list[Any]) -> dict[Any, PlaceCutoffs]:
    """The stated cutoffs of each business, one query for all of them."""
    found: dict[Any, PlaceCutoffs] = defaultdict(dict)
    rows = db.query(
        ProducerLocation.producer_id,
        ProducerLocation.id,
        ProducerLocation.order_cutoff_day,
        ProducerLocation.order_cutoff_time,
    ).filter(
        ProducerLocation.producer_id.in_([p.id for p in producers]),
        ProducerLocation.order_cutoff_day.isnot(None),
    )
    for producer_id, point_id, day, close in rows:
        cutoff = row_cutoff(day, close)
        if cutoff:
            found[producer_id][point_id] = cutoff
    for producer in producers:
        for zone in producer.delivery_zones or []:
            cutoff = row_cutoff(
                zone.get("order_cutoff_day"), zone.get("order_cutoff_time")
            )
            if cutoff:
                found[producer.id][zone.get("name")] = cutoff
    return found


def still_open(
    slots: list[Slot], cutoffs: PlaceCutoffs, now_utc: datetime
) -> list[Slot]:
    """The slots whose own place still takes orders for that day."""
    if not cutoffs:
        return slots
    return [
        slot
        for slot in slots
        if not cutoff_passed(
            slot, cutoffs.get(slot.location_id or slot.zone_name), now_utc
        )
    ]
