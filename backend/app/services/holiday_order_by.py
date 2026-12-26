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
          or a full slot: a card cannot say which product is wanted.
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


def _first_day(holiday: date) -> date:
    return holiday - timedelta(days=SHOW_DAYS_BEFORE)


def _stated_rows(
    producer: Producer, days_of: dict[Any, set[int]]
) -> list[tuple[set[int], Cutoff]]:
    """(weekdays, cutoff) of each pickup point and delivery area that has a
    stated closing time: its own, else the business's single order day."""
    from app.services.order_places import ORDER_POINT_KINDS

    business = window_cutoff(producer.order_window)  # type: ignore[arg-type]
    found: list[tuple[set[int], Cutoff]] = []
    for loc in producer.locations:
        if loc.kind not in ORDER_POINT_KINDS:
            continue
        cutoff = row_cutoff(loc.order_cutoff_day, loc.order_cutoff_time) or business
        days = days_of.get(loc.id) or _weekdays(loc.pickup_days)
        if cutoff and days:
            found.append((days, cutoff))
    for area in producer.delivery_areas:
        cutoff = row_cutoff(area.order_cutoff_day, area.order_cutoff_time) or business
        days = _weekdays(area.delivery_days)
        if cutoff and days:
            found.append((days, cutoff))
    return found


def _weekdays(days: Any) -> set[int]:
    return {DELIVERY_DAYS.index(d) for d in days or [] if d in DELIVERY_DAYS}


def stated_deadlines(
    rows: list[tuple[set[int], Cutoff]], closed: ClosedDays, holiday: date
) -> list[datetime]:
    """When each row stops taking orders for its last date before the holiday,
    whether or not that moment has passed. Festivals and closed days skipped."""
    found = []
    for weekdays, cutoff in rows:
        day = holiday - timedelta(days=1)
        while day >= _first_day(holiday):
            if israel_weekday(day) in weekdays and offered_on(
                day, cutoff, closed, LONG_AGO
            ):
                found.append(open_until(day, cutoff))
                break
            day -= timedelta(days=1)
    return found


def site_deadlines(
    slots: list[Slot], cutoffs: order_cutoffs.PlaceCutoffs, lead_hours: int
) -> list[datetime]:
    """The same for orders on the site: per place, its last slot before the
    holiday, minus the notice the business asks for, or its stated closing time
    if that comes first (the two rules of open_and_full_slots)."""
    last: dict[tuple[str, tuple[str, str]], Slot] = {}
    for slot in slots:  # sorted by start
        last[(slot.fulfilment, slot.place())] = slot
    found = []
    for slot in last.values():
        deadline = slot.start - timedelta(hours=lead_hours)
        cutoff = cutoffs.get(slot.location_id or slot.zone_name)
        if cutoff is not None:
            day = slot.start.astimezone(ISRAEL_TZ).date()
            deadline = min(deadline, open_until(day, cutoff))
        found.append(deadline)
    return found


def _slots_before(
    db: Session,
    producer: Producer,
    row: ProducerOrderSettings,
    windows: list[Any],
    holiday: date,
) -> list[Slot]:
    """Every slot of the weeks before the holiday, the past ones included, so a
    business whose last slot has closed reads as closed and not as «no data».
    Only slots a buyer can use, as the order menu decides (_reachable_slots)."""
    from app.services.product_order_menu import _reachable_slots, closed_days

    start = datetime.combine(_first_day(holiday), time(0, 0), tzinfo=ISRAEL_TZ)
    rules = rules_of(row, lead_time_hours=0)
    slots = compute_slots(
        windows_for(rules, windows),
        rules,
        start.astimezone(UTC),
        closed_days(producer),
        SHOW_DAYS_BEFORE,
    )
    has_points = any(s.location_id is not None for s in slots)
    return _reachable_slots(db, producer, slots, has_points)


def _entry(deadlines: list[datetime], now: datetime) -> dict[str, Any] | None:
    """The earliest deadline still open; closed when all have passed; None when
    there never was one."""
    if not deadlines:
        return None
    still_open = [d for d in deadlines if d > now]
    return {"open_until": min(still_open) if still_open else None}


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
    from app.services.product_order_menu import closed_days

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
    found: dict[str, dict[str, Any]] = {}
    for producer in producers:
        closed = closed_days(producer)
        mine = windows.get(producer.id, [])
        row = settings.get(producer.id)
        deadlines: list[datetime] = []
        if row is not None:
            slots = _slots_before(db, producer, row, mine, holiday)
            deadlines = site_deadlines(
                slots, cutoffs.get(producer.id, {}), int(row.lead_time_hours)
            )
        if not deadlines and not closed.open_ended:
            deadlines = stated_deadlines(
                _stated_rows(producer, _pickup_weekdays(mine)), closed, holiday
            )
        entry = _entry(deadlines, now)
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
