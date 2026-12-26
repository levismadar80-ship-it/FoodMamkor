# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot join [tool.mypy].files here (MEH-4870)
"""
Module:   holiday_order_by
Purpose:  «הזמנה עד ד׳ 10.2» on a holiday page card: the last moment to order
          from a business so the order is handed over before the holiday
          (MEH-4870).
Touches:  Reads producers, pickup points, delivery areas, order windows and
          order settings. Writes nothing.
Does NOT: invent a deadline. A business that takes no orders on the site and
          states no closing time gets no entry, so its card shows no line.
          Does NOT know a city (the holiday page has none): the earliest
          deadline still open wins. Does NOT count a product's own lead days
          or a full slot: a card cannot say which product is wanted. Does NOT
          give a date for a parcel by post: nobody knows when it arrives.
Related:  services/next_handover.py (stated cutoffs) ·
          services/product_order_slots.py compute_slots (site orders) ·
          frontend/lib/holiday-order-by.js (the words) ·
          tests/test_meh4870_holiday_order_by.py
History:  MEH-4870 (creation, 26/12/2026)
"""

from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from sqlalchemy.orm import Session, selectinload

from app.models.models import Producer
from app.models.product_orders import ProducerOrderSettings
from app.schemas.schemas import DELIVERY_DAYS
from app.services import order_cutoffs
from app.services.next_handover import (
    Cutoff,
    offered_on,
    open_until,
    row_cutoff,
    window_cutoff,
)
from app.services.order_delivery_days import CityDays, area_days, fits
from app.services.product_order_slots import (
    ClosedDays,
    Slot,
    compute_slots,
    israel_weekday,
    rules_of,
    windows_for,
)
from app.utils.clock import ISRAEL_TZ

# A weekly cutoff can fall almost two weeks before the holiday, so three weeks
# leave time to act. Same runway as the holiday banner (lib/holidays.js).
SHOW_DAYS_BEFORE = 21
MAX_IDS = 60
LONG_AGO = datetime(1970, 1, 1, tzinfo=UTC)
# (the weekdays a place hands over, when its orders close)
StatedRow = tuple[set[int], Cutoff]


def _first_day(holiday: date) -> date:
    return holiday - timedelta(days=SHOW_DAYS_BEFORE)


def _point_rows(producer: Producer, days_of: dict[Any, set[int]]) -> list[StatedRow]:
    """(weekdays, cutoff) of each pickup point with a stated closing time: its
    own, else the business's single order day."""
    from app.services.order_places import ORDER_POINT_KINDS

    business = window_cutoff(producer.order_window)  # type: ignore[arg-type]
    found: list[StatedRow] = []
    for loc in producer.locations:
        if loc.kind not in ORDER_POINT_KINDS:
            continue
        cutoff = row_cutoff(loc.order_cutoff_day, loc.order_cutoff_time) or business
        days = days_of.get(loc.id) or _weekdays(loc.pickup_days)
        if cutoff and days:
            found.append((days, cutoff))
    return found


def _area_rows(producer: Producer) -> list[StatedRow]:
    """The same for each delivery area; none when delivery is switched off
    (its rows stay in the database, and her page hides them)."""
    if not producer.offers_delivery:
        return []
    business = window_cutoff(producer.order_window)  # type: ignore[arg-type]
    found: list[StatedRow] = []
    for area in producer.delivery_areas:
        city = area_days(area)
        cutoff = city.cutoff or business
        if cutoff and city.days:
            found.append((set(city.days), cutoff))
    return found


def _weekdays(days: Any) -> set[int]:
    return {DELIVERY_DAYS.index(d) for d in days or [] if d in DELIVERY_DAYS}


def stated_deadlines(
    rows: list[StatedRow],
    closed: ClosedDays,
    holiday: date,
    opens: date | None = None,
) -> list[datetime]:
    """When each row stops taking orders for its last date before the holiday,
    whether or not that moment has passed. Festivals and closed days skipped,
    and so are the days before the business opens (`opens`)."""
    found = []
    first = max(_first_day(holiday), opens or _first_day(holiday))
    for weekdays, cutoff in rows:
        day = holiday - timedelta(days=1)
        while day >= first:
            if israel_weekday(day) in weekdays and offered_on(
                day, cutoff, closed, LONG_AGO
            ):
                found.append(open_until(day, cutoff))
                break
            day -= timedelta(days=1)
    return found


def _slot_deadline(
    slot: Slot, cutoffs: list[Cutoff | None], lead_hours: int
) -> datetime:
    """The slot's start minus the notice the business asks for, or a stated
    closing time if that comes first (the two rules of the order form)."""
    day = slot.start.astimezone(ISRAEL_TZ).date()
    closings = [open_until(day, cutoff) for cutoff in cutoffs if cutoff is not None]
    return min([slot.start - timedelta(hours=lead_hours), *closings])


def _cities(producer: Producer) -> list[CityDays]:
    """Every kind of buyer's city a delivery can be priced for: one per area
    row, and the rest of the country when she delivers everywhere."""
    if not producer.offers_delivery:
        return []
    own_fee = producer.delivery_fee is not None
    found = [
        area_days(area)
        for area in producer.delivery_areas
        if own_fee or area.delivery_fee is not None
    ]
    if own_fee and producer.delivery_nationwide:
        found.append(CityDays(zone=None, days=frozenset()))
    return found


def site_deadlines(
    slots: list[Slot],
    cutoffs: order_cutoffs.PlaceCutoffs,
    lead_hours: int,
    cities: list[CityDays],
) -> list[datetime]:
    """The same for orders on the site: the last slot before the holiday of
    each pickup place, and of each city a delivery reaches (by the form's own
    rule, order_delivery_days.fits)."""
    pickup: dict[Any, Slot] = {}
    for slot in slots:  # sorted by start
        if slot.fulfilment == "pickup":
            pickup[slot.location_id] = slot
    found = [
        _slot_deadline(slot, [cutoffs.get(place)], lead_hours)
        for place, slot in pickup.items()
    ]
    deliveries = [slot for slot in slots if slot.fulfilment == "delivery"]
    zones = {slot.zone_name for slot in deliveries if slot.zone_name}
    for city in cities:
        reach = [slot for slot in deliveries if fits(slot, city, zones)]
        if reach:
            stated = [cutoffs.get(reach[-1].zone_name), city.cutoff]
            found.append(_slot_deadline(reach[-1], stated, lead_hours))
    return found


def _slots_before(
    producer: Producer, row: ProducerOrderSettings, windows: list[Any], holiday: date
) -> list[Slot]:
    """Every slot of the weeks before the holiday, the past ones included, so a
    business whose last slot has closed reads as closed and not as «no data»."""
    from app.services.product_order_menu import closed_days

    start = datetime.combine(_first_day(holiday), time(0, 0), tzinfo=ISRAEL_TZ)
    rules = rules_of(row, lead_time_hours=0)
    return compute_slots(
        windows_for(rules, windows),
        rules,
        start.astimezone(UTC),
        closed_days(producer),
        SHOW_DAYS_BEFORE,
    )


def _with_pickup_place(slots: list[Slot], has_home: bool) -> list[Slot]:
    """MEH-4561: a pickup slot with no point is picked up at the main address;
    with none the order form offers no pickup (_reachable_slots)."""
    if has_home or any(slot.location_id is not None for slot in slots):
        return slots
    return [slot for slot in slots if slot.fulfilment != "pickup"]


def _entry(
    deadlines: list[datetime], now: datetime, ships: bool
) -> dict[str, Any] | None:
    """The earliest deadline still open; closed when all have passed; None when
    there never was one. A business that also ships by post still sells, and
    nobody knows when a parcel arrives, so it is never called closed."""
    still_open = [d for d in deadlines if d > now]
    if still_open:
        return {"open_until": min(still_open)}
    return {"open_until": None} if deadlines and not ships else None


def holiday_order_by(
    db: Session, ids: list[Any], holiday: date, now: datetime
) -> dict[str, dict[str, Any]]:
    """`{business id: {"open_until": datetime | None}}` for the cards of one
    holiday page; None says orders for the holiday have closed. Empty when the
    holiday has begun or is more than SHOW_DAYS_BEFORE away. A business the
    catalog does not show is left out (the ids come from the browser)."""
    # Imported here: producer_listing → product_order_menu → indexnow →
    # producer_listing at import time (the same cycle as order_date_filter).
    from app.services.order_date_filter import _windows_by_producer
    from app.services.producer_listing import (
        catalog_default_availability_condition,
        is_business,
        site_orders_condition,
    )
    from app.services.product_order_menu import closed_days, home_place_clause
    from app.services.product_order_shipping import offers_shipping

    today = now.astimezone(ISRAEL_TZ).date()
    if not ids or not today < holiday <= today + timedelta(days=SHOW_DAYS_BEFORE):
        return {}
    shown = [Producer.id.in_(ids), is_business()]
    producers = (
        db.query(Producer)
        .options(
            selectinload(Producer.locations), selectinload(Producer.delivery_areas)
        )
        .filter(*shown, catalog_default_availability_condition())
        .all()
    )
    on_site = [
        row.id for row in db.query(Producer.id).filter(*shown, site_orders_condition())
    ]
    settings = {
        row.producer_id: row
        for row in db.query(ProducerOrderSettings).filter(
            ProducerOrderSettings.producer_id.in_(on_site)
        )
    }
    windows = _windows_by_producer(db, [p.id for p in producers])
    cutoffs = order_cutoffs.place_cutoffs(db, producers)
    homes = {
        row.id
        for row in db.query(Producer.id).filter(
            Producer.id.in_(on_site), home_place_clause(Producer.id)
        )
    }
    found: dict[str, dict[str, Any]] = {}
    for producer in producers:
        mine = windows.get(producer.id, [])
        row = settings.get(producer.id)
        slots: list[Slot] = []
        if row is not None:
            slots = _with_pickup_place(
                _slots_before(producer, row, mine, holiday), producer.id in homes
            )
        lead_hours = int(row.lead_time_hours) if row is not None else 0
        deadlines = site_deadlines(
            slots, cutoffs.get(producer.id, {}), lead_hours, _cities(producer)
        )
        # A way to receive that the site does not sell is still ordered from
        # the business itself, by the hours on her page.
        on_the_site = {slot.fulfilment for slot in slots}
        stated: list[StatedRow] = []
        if "pickup" not in on_the_site:
            stated += _point_rows(producer, _pickup_weekdays(mine))
        if "delivery" not in on_the_site:
            stated += _area_rows(producer)
        closed = closed_days(producer)
        if stated and not closed.open_ended:
            deadlines += stated_deadlines(
                stated, closed, holiday, producer.opening_date
            )
        entry = _entry(deadlines, now, offers_shipping(row))
        if entry is not None:
            found[str(producer.id)] = entry
    return found


def _pickup_weekdays(windows: list[Any]) -> dict[Any, set[int]]:
    """The days each pickup point is open by its order hours (point_days, from
    the windows already read)."""
    found: dict[Any, set[int]] = {}
    for window in windows:
        if window.fulfilment == "pickup" and window.location_id is not None:
            found.setdefault(window.location_id, set()).add(window.weekday)
    return found
