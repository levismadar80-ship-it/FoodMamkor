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
          deadline still open wins. A slot the business's cap has filled gives
          no deadline. Of the products' own lead days it counts only the
          shortest: a card cannot say which product is wanted. Does NOT read the
          daily amount left of a product. Does NOT give a date for a parcel by post: nobody knows when it arrives.
Related:  services/next_handover.py (stated cutoffs) ·
          services/product_order_slots.py compute_slots (site orders) ·
          frontend/lib/holiday-order-by.js (the words) ·
          tests/test_meh4870_holiday_order_by.py
History:  MEH-4870 (creation, 26/12/2026)
"""

from datetime import UTC, date, datetime, time, timedelta
from typing import Any, cast

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.catalog import DeliveryArea, Product, ProductVariant
from app.models.models import Producer
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.schemas.schemas import DELIVERY_DAYS
from app.services import order_cutoffs, order_places
from app.services import product_order_delivery as delivery
from app.services.delivery_zones import zone_names
from app.services.next_handover import (
    Cutoff,
    offered_on,
    open_until,
    row_cutoff,
    window_cutoff,
)
from app.services.order_delivery_days import CityDays, area_days, fits
from app.services.product_lead_days import site_lead_hours
from app.services.product_order_clock import last_open_moment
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
# (the weekdays a place hands over, when its orders close); no weekdays or no
# closing time is a place that takes orders until nobody knows when
StatedRow = tuple[set[int], Cutoff | None]


def _first_day(holiday: date) -> date:
    return holiday - timedelta(days=SHOW_DAYS_BEFORE)


def _point_rows(
    producer: Producer, days_of: dict[Any, set[int]], on_the_site: set[Any]
) -> list[StatedRow]:
    """(weekdays, cutoff) of each pickup point the site has no hours for: its
    own closing time, else the business's single order day."""
    business = window_cutoff(producer.order_window)  # type: ignore[arg-type]
    found: list[StatedRow] = []
    for loc in producer.locations:
        if loc.kind not in order_places.ORDER_POINT_KINDS or loc.id in on_the_site:
            continue
        cutoff = row_cutoff(loc.order_cutoff_day, loc.order_cutoff_time) or business
        days = days_of.get(loc.id) or _weekdays(loc.pickup_days)
        found.append((days, cutoff))
    return found


def _area_rows(producer: Producer, on_the_site: bool) -> list[StatedRow]:
    """The same for each delivery area; none when delivery is switched off
    (its rows stay in the database, and her page hides them). With deliveries
    on the site, only the areas the site cannot price: those still call."""
    if not producer.offers_delivery:
        return []
    business = window_cutoff(producer.order_window)  # type: ignore[arg-type]
    found: list[StatedRow] = []
    for area in producer.delivery_areas:
        if on_the_site and _priced(producer, area):
            continue
        city = area_days(area)
        found.append((set(city.days), city.cutoff or business))
    return found


def _priced(producer: Producer, area: DeliveryArea) -> bool:
    return producer.delivery_fee is not None or area.delivery_fee is not None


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
        if cutoff is None:
            continue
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
    slot: Slot, cutoffs: list[Cutoff | None], lead_hours: int, lead_days: int
) -> datetime:
    """The first of the order form's three rules to refuse the slot: the notice
    in hours, a stated closing time, and the notice in days of the product
    that needs least (product_lead_days: by the day, so until its midnight)."""
    day = slot.start.astimezone(ISRAEL_TZ).date()
    closings = [open_until(day, cutoff) for cutoff in cutoffs if cutoff is not None]
    if lead_days:
        closings.append(open_until(day - timedelta(days=lead_days - 1), None))
    return min([slot.start - timedelta(hours=lead_hours), *closings])


def _priced_cities(producer: Producer) -> list[CityDays]:
    """Every kind of buyer's city a delivery can be priced for: one per area
    row, and the rest of the country when she delivers everywhere."""
    if not producer.offers_delivery:
        return []
    found = [
        area_days(area) for area in producer.delivery_areas if _priced(producer, area)
    ]
    if producer.delivery_fee is not None and producer.delivery_nationwide:
        found.append(CityDays(zone=None, days=frozenset()))
    return found


def site_deadlines(
    slots: list[Slot],
    cutoffs: order_cutoffs.PlaceCutoffs,
    notice: tuple[int, int],
    cities: list[CityDays],
    now: datetime,
) -> list[datetime]:
    """The same for orders on the site: the last slot before the holiday of
    each pickup place, and of each city a delivery reaches (by the form's own
    rule, order_delivery_days.fits). `notice`: in hours, and in days."""
    pickup: dict[Any, Slot] = {}
    for slot in slots:  # sorted by start
        if slot.fulfilment == "pickup":
            pickup[slot.location_id] = slot
    found = [
        _slot_deadline(slot, [cutoffs.get(place)], *notice)
        for place, slot in pickup.items()
    ]
    deliveries = [slot for slot in slots if slot.fulfilment == "delivery"]
    # As on the form, only hours still to come give a city hours of its own;
    # with nothing to come the past ones say that orders have closed.
    ahead = [slot for slot in deliveries if slot.start > now] or deliveries
    zones = {slot.zone_name for slot in ahead if slot.zone_name}
    for city in cities:
        reach = [slot for slot in deliveries if fits(slot, city, zones)]
        if reach:
            stated = [cutoffs.get(reach[-1].zone_name), city.cutoff]
            found.append(_slot_deadline(reach[-1], stated, *notice))
    return found


def _menu_weeks(
    db: Session, producers: list[Producer], settings: dict[Any, ProducerOrderSettings]
) -> dict[Any, list[Any]]:
    """Each business's week exactly as its order menu reads it
    (product_order_menu.open_and_full_slots): a zone that is gone is shared
    hours, a day-mode business hands over any day, and only then one week for
    every pickup point. One query for all of them."""
    from app.services.product_order_menu import _without_zone

    raw: dict[Any, list[Any]] = {p.id: [] for p in producers}
    for window in db.query(ProducerOrderWindow).filter(
        ProducerOrderWindow.producer_id.in_(list(raw))
    ):
        raw[window.producer_id].append(window)
    found = {}
    for producer in producers:
        known = zone_names(producer)
        mine = [
            w if not w.zone_name or w.zone_name in known else _without_zone(w)
            for w in raw[producer.id]
        ]
        if producer.id in settings:
            mine = windows_for(rules_of(settings[producer.id]), mine)
        points = [
            loc.id
            for loc in producer.locations
            if loc.kind in order_places.ORDER_POINT_KINDS
        ]
        found[producer.id] = order_places.expand_to_points(mine, points)
    return found


def _slots_before(
    producer: Producer, row: ProducerOrderSettings, windows: list[Any], holiday: date
) -> list[Slot]:
    """Every slot of the weeks before the holiday, the past ones included, so a
    business whose last slot has closed reads as closed and not as «no data»."""
    from app.services.product_order_menu import closed_days

    start = datetime.combine(_first_day(holiday), time(0, 0), tzinfo=ISRAEL_TZ)
    return compute_slots(
        windows,
        rules_of(row, lead_time_hours=0),
        start.astimezone(UTC),
        closed_days(producer),
        SHOW_DAYS_BEFORE,
    )


def _reachable(
    db: Session, producer: Producer, slots: list[Slot], has_home: bool
) -> list[Slot]:
    """product_order_menu._reachable_slots, from rows already read: no pickup
    without a place, no delivery that no city can be priced for."""
    gone = set()
    if not has_home and all(slot.location_id is None for slot in slots):
        gone.add("pickup")
    if not delivery.can_price_some_city(db, producer, producer.delivery_areas):
        gone.add("delivery")
    return [slot for slot in slots if slot.fulfilment not in gone]


def _slots_with_room(
    db: Session,
    slots_of: dict[Any, list[Slot]],
    settings: dict[Any, ProducerOrderSettings],
    now: datetime,
) -> dict[Any, list[Slot]]:
    """Without the coming slots a business's cap has filled, as on its order
    menu. A slot that has passed stays: it says orders have closed. One query."""
    from app.services.order_date_filter import _loads

    caps = {
        pid: int(settings[pid].auto_confirm_slot_cap)
        for pid, slots in slots_of.items()
        if slots and settings[pid].auto_confirm_slot_cap is not None
    }
    if not caps:
        return slots_of
    starts = [slot.start for pid in caps for slot in slots_of[pid]]
    loads = _loads(db, caps, min(starts), max(starts) + timedelta(seconds=1))
    return slots_of | {
        pid: [
            slot
            for slot in slots_of[pid]
            if slot.start <= now
            or loads[pid].taken(slot.start, slot.fulfilment, slot.place()) < cap
        ]
        for pid, cap in caps.items()
    }


def _shortest_leads(
    db: Session, settings: dict[Any, ProducerOrderSettings]
) -> dict[Any, int]:
    """The days ahead that the quickest product on each menu asks for."""
    from app.services.product_order_menu import menu_product_clause

    if not settings:
        return {}
    on_menu = [
        and_(
            Product.producer_id == producer_id,
            Product.in_stock.isnot(False),
            # product_variants.has_stock: every variant out = the product is out.
            or_(~Product.variants.any(), Product.variants.any(ProductVariant.in_stock)),
            menu_product_clause(bool(row.alcohol_licensed)),
        )
        for producer_id, row in settings.items()
    ]
    rows = db.execute(
        select(Product.producer_id, func.min(func.coalesce(Product.lead_days, 0)))
        .where(or_(*on_menu))
        .group_by(Product.producer_id)
    )
    return {producer_id: int(days) for producer_id, days in rows}


def _order_by_of(
    deadlines: list[datetime], now: datetime, may_take_more: bool
) -> dict[str, Any] | None:
    """The earliest deadline still open; closed when all have passed; None when
    there never was one. `may_take_more`: some way to order has no closing time
    we know, so the business is never called closed."""
    still_open = [d for d in deadlines if d > now]
    if still_open:
        return {"open_until": min(still_open)}
    return {"open_until": None} if deadlines and not may_take_more else None


def holiday_order_by(
    db: Session, ids: list[Any], holiday: date, now: datetime
) -> dict[str, dict[str, Any]]:
    """`{business id: {"open_until": datetime | None}}` for the cards of one
    holiday page; None says orders for the holiday have closed. Empty when the
    holiday has begun or is more than SHOW_DAYS_BEFORE away. A business the
    catalog does not show is left out (the ids come from the browser)."""
    # Imported here: producer_listing → product_order_menu → indexnow →
    # producer_listing at import time (the same cycle as order_date_filter).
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
    windows = _menu_weeks(db, producers, settings)
    leads = _shortest_leads(db, settings)
    cutoffs = order_cutoffs.place_cutoffs(db, producers)
    homes = {
        row.id
        for row in db.query(Producer.id).filter(
            Producer.id.in_(on_site), home_place_clause(Producer.id)
        )
    }
    # A menu with nothing in stock sells nothing on the site, whatever its hours.
    slots_of = {
        p.id: _reachable(
            db,
            p,
            _slots_before(p, settings[p.id], windows.get(p.id, []), holiday),
            p.id in homes,
        )
        for p in producers
        if p.id in settings and p.id in leads
    }
    with_room = _slots_with_room(db, slots_of, settings, now)
    found: dict[str, dict[str, Any]] = {}
    for producer in producers:
        mine = windows.get(producer.id, [])
        row = settings.get(producer.id)
        slots = slots_of.get(producer.id, [])
        lead_hours = site_lead_hours(producer, row) if row is not None else 0
        deadlines = site_deadlines(
            with_room.get(producer.id, []),
            cutoffs.get(producer.id, {}),
            (lead_hours, leads.get(producer.id, 0)),
            _priced_cities(producer),
            now,
        )
        observant = bool(row is not None and row.shabbat_observant)
        deadlines = [last_open_moment(observant, at) for at in deadlines]
        # A way to receive that the site does not sell is still ordered from
        # the business itself, by the hours on her page.
        points = {slot.location_id for slot in slots if slot.fulfilment == "pickup"}
        delivers = any(slot.fulfilment == "delivery" for slot in slots)
        stated = _point_rows(producer, _pickup_weekdays(mine), points)
        stated += _area_rows(producer, delivers)
        closed = closed_days(producer)
        if stated and not closed.open_ended:
            deadlines += stated_deadlines(
                stated, closed, holiday, cast("date | None", producer.opening_date)
            )
        # A parcel arrives nobody knows when; a personal request and a place
        # with no stated closing time are answered by the business.
        may_take_more = (
            offers_shipping(row)
            or bool(row is not None and row.custom_requests)
            or any(not days or cutoff is None for days, cutoff in stated)
        )
        entry = _order_by_of(deadlines, now, may_take_more)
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
