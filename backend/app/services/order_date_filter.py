"""
Module:   order_date_filter
Purpose:  «למתי?» on the businesses list (MEH-4074): which businesses a buyer
          can really order from for one Israel date — they take orders on the
          site and the slot engine offers them at least one slot that day.
Touches:  Reads producers, producer_order_settings, producer_order_windows,
          products, product_orders. Writes nothing.
Does NOT: compute a slot (services/product_order_slots.compute_slots does) or
          decide whether a business takes orders (producer_listing.
          site_orders_condition does). It batches what product_order_menu.
          offered_slots reads for one business, so the list costs a fixed
          number of queries, not a set per card. tests/test_meh4074_order_date_filter.py
          holds the two answers together, one rule per case.
          Does NOT touch the weekday delivery filter (?delivery_days=,
          producer_listing._delivery_day_condition) — that one reads the
          delivery areas, not the order windows.
Related:  app/services/product_order_menu.py:217 (offered_slots, the one-business
          twin), app/services/product_catalog.py (the 422 for the date)
History:  MEH-4074 (creation)
"""

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.data.cities import canonical_city
from app.models.catalog import DeliveryArea, Product, ProducerLocation
from app.models.models import Producer
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
)
from app.services import order_delivery_days, order_places
from app.services import product_order_delivery as delivery
from app.services.product_order_slots import (
    SLOT_HORIZON_MAX_DAYS,
    Slot,
    rules_of,
    windows_for,
    compute_slots,
    horizon_days,
    israel_weekday,
)
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

ORDER_DATE_DETAIL = "תאריך לא זמין — אפשר לבחור מהיום ועד 60 יום קדימה"


def validate_order_date(order_date: date | None) -> None:
    """422 for a date before today or past the 60-day horizon (Israel clock)."""
    if order_date is None:
        return
    today = israel_today()
    # compute_slots offers offsets 0..horizon-1, so the last day with a slot
    # is today + 59 (review of MEH-4074: day 60 was accepted and always empty).
    if not today <= order_date < today + timedelta(days=SLOT_HORIZON_MAX_DAYS):
        raise HTTPException(status_code=422, detail=ORDER_DATE_DETAIL)


def _slot_day(slot: Slot) -> date:
    return slot.start.replace(tzinfo=UTC).astimezone(ISRAEL_TZ).date()


def _site_order_rows(db: Session) -> list[tuple[ProducerOrderSettings, Producer]]:
    # Imported here: producer_listing → product_order_menu → indexnow →
    # producer_listing at import time (the same cycle site_orders_condition avoids).
    from app.services.producer_listing import site_orders_condition  # noqa: PLC0415

    producers = {p.id: p for p in db.query(Producer).filter(site_orders_condition())}
    if not producers:
        return []
    rows = (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id.in_(list(producers)))
        .all()
    )
    return [(row, producers[row.producer_id]) for row in rows]


def _windows_by_producer(db: Session, ids: list[Any]) -> dict[Any, list[Any]]:
    grouped: dict[Any, list[Any]] = defaultdict(list)
    for window in (
        db.query(ProducerOrderWindow)
        .filter(ProducerOrderWindow.producer_id.in_(ids))
        .all()
    ):
        grouped[window.producer_id].append(window)
    # MEH-4187: the same reading as the menu (one week for every point, a point
    # that is gone or no longer pickup offers nothing), so the filter agrees.
    points: dict[Any, list[Any]] = defaultdict(list)
    for producer_id, point_id in (
        db.query(ProducerLocation.producer_id, ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id.in_(ids),
            ProducerLocation.kind.in_(order_places.ORDER_POINT_KINDS),
        )
        .all()
    ):
        points[producer_id].append(point_id)
    return {
        producer_id: order_places.expand_to_points(rows, points[producer_id])
        for producer_id, rows in grouped.items()
    }


def _longest_leads(db: Session, rows: list[ProducerOrderSettings]) -> dict[Any, int]:
    """product_order_menu._longest_lead for every row, in one query."""
    from app.services.product_order_menu import menu_product_clause  # noqa: PLC0415

    clauses = [
        and_(
            Product.producer_id == row.producer_id,
            menu_product_clause(bool(row.alcohol_licensed)),
        )
        for row in rows
    ]
    found = db.execute(
        select(Product.producer_id, func.max(Product.lead_days))
        .where(or_(*clauses))
        .group_by(Product.producer_id)
    ).all()
    return {pid: int(lead) for pid, lead in found if lead is not None}


def _loads(
    db: Session, caps: dict[Any, int], day_start: datetime, day_end: datetime
) -> dict[Any, order_places.SlotLoad]:
    """product_order_menu._slot_load for every capped business, one query."""
    if not caps:
        return {}
    rows = (
        db.query(
            ProductOrder.producer_id,
            ProductOrder.slot_start,
            ProductOrder.fulfilment,
            ProductOrder.pickup_location_id,
            ProductOrder.delivery_zone_name,
            func.count(),
        )
        .filter(
            ProductOrder.producer_id.in_(list(caps)),
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
            ProductOrder.slot_start >= day_start,
            ProductOrder.slot_start < day_end,
        )
        .group_by(
            ProductOrder.producer_id,
            ProductOrder.slot_start,
            ProductOrder.fulfilment,
            ProductOrder.pickup_location_id,
            ProductOrder.delivery_zone_name,
        )
        .all()
    )
    grouped: dict[Any, list[Any]] = {pid: [] for pid in caps}
    for pid, *rest in rows:
        grouped[pid].append(rest)
    return {pid: order_places.SlotLoad(group) for pid, group in grouped.items()}


def _day_bounds_utc(day: date) -> tuple[datetime, datetime]:
    start = datetime.combine(day, datetime.min.time(), tzinfo=ISRAEL_TZ)
    end = datetime.combine(
        day + timedelta(days=1), datetime.min.time(), tzinfo=ISRAEL_TZ
    )
    return (
        start.astimezone(UTC).replace(tzinfo=None),
        end.astimezone(UTC).replace(tzinfo=None),
    )


def _areas_by_producer(db: Session, ids: list[Any]) -> dict[Any, list[Any]]:
    """delivery_areas rows for `ids`, one query (can_price_some_city's input)."""
    grouped: dict[Any, list[Any]] = {pid: [] for pid in ids}
    if ids:
        for area in db.query(DeliveryArea).filter(DeliveryArea.producer_id.in_(ids)):
            grouped[area.producer_id].append(area)
    return grouped


def _may_open(
    windows: list[Any], closed: Any, offset: int, horizon: int, day: date
) -> bool:
    """Cheap answers before the slot engine: past the horizon, a closed day,
    or no window on that weekday can never give a slot (review of MEH-4074)."""
    if not 0 <= offset < horizon or closed.covers(day):
        return False
    return any(w.weekday == israel_weekday(day) for w in windows)


def producer_ids_open_on(
    db: Session,
    day: date,
    fulfilment: str | None = None,
    *,
    delivery_cities: tuple[str, ...] = (),
) -> set[Any]:
    """Businesses with a selectable slot, scoped to an eligible city for delivery."""
    # Imported here for the same cycle as _site_order_rows.
    from app.services.product_order_menu import closed_days, normalize_window_zones  # noqa: PLC0415

    candidates = _site_order_rows(db)
    if not candidates:
        return set()
    ids = [row.producer_id for row, _ in candidates]
    windows = _windows_by_producer(db, ids)
    leads = _longest_leads(db, [row for row, _ in candidates])
    offset = (day - israel_today()).days
    day_slots: dict[Any, list[Slot]] = {}
    scoped_areas = (
        _areas_by_producer(db, ids)
        if delivery_cities and fulfilment != "pickup"
        else None
    )
    for row, producer in candidates:
        # MEH-4012: a day-mode business with no windows hands over any day.
        mine = windows_for(
            rules_of(row),
            normalize_window_zones(windows.get(row.producer_id, []), producer),
        )
        closed = closed_days(producer)
        horizon = horizon_days(leads.get(row.producer_id), int(row.horizon_days))
        if not _may_open(mine, closed, offset, horizon, day):
            continue
        slots = compute_slots(mine, rules_of(row), utc_now(), closed, horizon)
        if scoped_areas is not None:
            areas = scoped_areas[row.producer_id]
            # Evaluate the full horizon, like checkout: a zone with its own
            # slots later in the week must not borrow today's shared hours.
            fitting = {
                slot
                for city in delivery_cities
                if _can_price_city(producer, city, areas)
                for slot in order_delivery_days.for_city(
                    slots, order_delivery_days.city_days_from_areas(areas, city)
                )
            }
            slots = [s for s in slots if s.fulfilment != "delivery" or s in fitting]
        slots = [
            s
            for s in slots
            if _slot_day(s) == day
            and (fulfilment is None or s.fulfilment == fulfilment)
        ]
        if slots:
            day_slots[row.producer_id] = slots
    if scoped_areas is None:
        _drop_unpriced_delivery(db, day_slots, {p.id: p for _, p in candidates})
    caps = {
        row.producer_id: int(row.auto_confirm_slot_cap)
        for row, _ in candidates
        if row.auto_confirm_slot_cap is not None and row.producer_id in day_slots
    }
    loads = _loads(db, caps, *_day_bounds_utc(day))
    return {
        pid
        for pid, slots in day_slots.items()
        if pid not in caps
        or any(
            loads[pid].taken(slot.start, slot.fulfilment, slot.place()) < caps[pid]
            for slot in slots
        )
    }


def _drop_unpriced_delivery(
    db: Session, day_slots: dict[Any, list[Slot]], producers: dict[Any, Producer]
) -> None:
    """MEH-3970: a delivery no city can be priced for is not offered. One
    delivery_areas query for every business that has a delivery slot."""
    ids = [
        pid
        for pid, slots in day_slots.items()
        if any(s.fulfilment == "delivery" for s in slots)
    ]
    areas = _areas_by_producer(db, ids)
    for pid in ids:
        if not delivery.can_price_some_city(db, producers[pid], areas[pid]):
            day_slots[pid] = [s for s in day_slots[pid] if s.fulfilment != "delivery"]
            if not day_slots[pid]:
                del day_slots[pid]


def _can_price_city(producer: Producer, city: str, areas: list[DeliveryArea]) -> bool:
    facts = delivery.facts_from_areas(producer, city, areas)
    try:
        delivery.refuse_unserved(facts, city)
    except delivery.DeliveryRefused:
        return False
    return facts.area_fee is not None or facts.fee is not None


def order_date_fulfilment(filters: dict[str, Any]) -> str | None:
    """The fulfilment the rest of the request already asked for: a delivery
    city or «משלוח» needs a delivery slot, «איסוף עצמי» a pickup slot."""
    wants_delivery = bool(
        filters.get("has_delivery")
        or filters.get("delivery_city")
        or filters.get("delivery_cities")
    )
    wants_pickup = bool(filters.get("pickup_points"))
    if wants_delivery and not wants_pickup:
        return "delivery"
    if wants_pickup and not wants_delivery:
        return "pickup"
    return None


def order_date_ids(db: Session, filters: dict[str, Any]) -> set[Any]:
    """The ids the listing keeps for `filters["order_date"]` (MEH-4074)."""
    from app.services.producer_listing import MAX_CITIES_PER_QUERY  # noqa: PLC0415

    raw = (
        [filters["delivery_city"]]
        if filters.get("delivery_city")
        else [c for c in filters.get("delivery_cities") or () if c and c.strip()][
            :MAX_CITIES_PER_QUERY
        ]
    )
    cities = tuple(
        dict.fromkeys(canonical_city(c) or c.strip() for c in raw if c.strip())
    )
    return producer_ids_open_on(
        db,
        filters["order_date"],
        order_date_fulfilment(filters),
        delivery_cities=cities,
    )
