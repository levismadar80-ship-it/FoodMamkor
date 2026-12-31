# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot join [tool.mypy].files here (Refs MEH-4069)
"""
Module:   cart_order_by
Purpose:  «שלחו את ההזמנה עד יום רביעי, 06.01, ב-18:00» in the cart
          reminder: the last moment to order this cart for the nearest day
          the business can still give it.
Touches:  DB read only.
Does NOT: hold any rule of its own. Which day takes the products is asked of
          the order route's own refusals, and the closing time comes from
          holiday_order_by.site_deadlines. Says nothing when nobody stated a
          closing time, or when only a parcel leaves on that day.
Related:  services/product_order_create._check_products (the same refusals),
          services/cart_reminder._send (the caller)
History:  Refs MEH-4069 (creation, 30/12/2026)
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, time, timedelta
from itertools import groupby
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.models import Producer, Product
from app.models.product_orders import ProducerOrderSettings, ProductOrderItem
from app.models.utc_datetime import as_utc
from app.services import (
    order_cutoffs,
    product_daily_stock,
    product_group_hours,
    product_lead_days,
    product_weekdays,
)
from app.services.holiday_order_by import _priced_cities, site_deadlines
from app.services.product_order_clock import last_open_moment
from app.services.product_order_guards import order_settings
from app.services.product_order_menu import offered_slots
from app.services.product_order_slots import Slot
from app.utils.clock import ISRAEL_TZ

# A closing time nearer than this has passed by the time the email is read.
TIME_TO_ACT = timedelta(hours=1)
HANDED_OVER = frozenset({"pickup", "delivery"})


def _takes(check: Callable[[], None]) -> bool:
    """Whether the order route would let this through."""
    try:
        check()
    except HTTPException:
        return False
    return True


def _nearest_day(
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    lines: list[ProductOrderItem],
    now: datetime,
) -> list[Slot]:
    """The slots this whole cart can be ordered for, on the first day that has any."""
    ids = [line.product_id for line in lines]
    alcohol = any(line.contains_alcohol for line in lines)

    def day_takes(start: datetime) -> None:
        product_weekdays.refuse_closed_day(db, ids, start)
        product_weekdays.refuse_out_of_season(db, ids, start)
        product_lead_days.refuse_too_soon(db, ids, start, now)
        product_daily_stock.refuse_over_limit(db, producer.id, lines, start)

    def hour_takes(start: datetime) -> None:
        product_group_hours.refuse_outside_hours(
            db, producer, ids, start, day_mode=bool(row.time_mode == "day")
        )

    slots = [
        slot
        for slot in offered_slots(db, producer, row, now)
        if slot.fulfilment in HANDED_OVER and (slot.alcohol_ok or not alcohol)
    ]
    by_day = groupby(slots, key=lambda s: product_daily_stock.israel_day(s.start))
    for _, group in by_day:
        day = list(group)
        if not _takes(lambda start=day[0].start: day_takes(start)):  # type: ignore[misc]
            continue
        fits = [s for s in day if _takes(lambda at=s.start: hour_takes(at))]  # type: ignore[misc]
        if fits:
            return fits
    return []


def _longest_lead(products: list[Any]) -> int:
    return max((int(p.lead_days or 0) for p in products), default=0)


def cart_order_by(
    db: Session,
    producer: Producer,
    cart: list[tuple[Any, Any, int]],
    now: datetime,
) -> datetime | None:
    """The closing moment on the Israel clock, or None when there is none to
    state. `cart`: (product id, variant id, quantity) of each line."""
    row = order_settings(db, producer.id)
    products = {
        p.id: p
        for p in db.query(Product).filter(Product.id.in_([pid for pid, _, _ in cart]))
    }
    if row is None or not products:
        return None
    now = as_utc(now)
    lines = [
        ProductOrderItem(
            product_id=product_id,
            variant_id=variant_id,
            qty=qty,
            contains_alcohol=bool(products[product_id].contains_alcohol),
        )
        for product_id, variant_id, qty in cart
        if product_id in products
    ]
    slots = _nearest_day(db, producer, row, lines, now)
    if not slots:
        return None
    lead_hours = product_lead_days.site_lead_hours(producer, row)
    deadlines = site_deadlines(
        slots,
        order_cutoffs.place_cutoffs(db, [producer])[producer.id],
        (lead_hours, _longest_lead(list(products.values()))),
        _priced_cities(producer),
        now,
    )
    first = min(deadlines, default=None)
    # With no notice asked, a deadline equal to a slot's own start is not a
    # closing time anybody stated.
    if first is None or (lead_hours == 0 and first in {s.start for s in slots}):
        return None
    first = last_open_moment(bool(row.shabbat_observant), first)
    if first < now + TIME_TO_ACT:
        return None
    local = first.astimezone(ISRAEL_TZ)
    # «until midnight» of a day reads as the evening before it.
    return local - timedelta(minutes=1) if local.time() == time(0) else local
