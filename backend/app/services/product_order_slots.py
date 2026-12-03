"""
Module:   product_order_slots
Purpose:  Turn a business's weekly ordering windows into the concrete time
          slots a buyer can pick in the coming days.
Touches:  Nothing. A pure function of (windows, settings, now): no DB, no
          clock read, no network. The caller passes `now`.
Does NOT: read `producers.order_window`. That column is when the owner
          ANSWERS orders (the "open for orders now" filter, MEH-1881); a
          window here is when she HANDS an order over, and says pickup or
          delivery. A bakery answers all week and hands over on Friday
          morning — two facts, two owners. What the two share is the
          calendar above them: a date the owner closed in `special_hours`
          and her vacation close this axis too (`ClosedDays`).
          Does NOT count how many orders a slot already holds — the auto-confirm cap
          is checked where the order is written (stage 2b of MEH-3216).
          `is_rest_time` reads Shabbat and the festivals off the Hebrew
          calendar (app/services/hebrew_calendar.py, MEH-3296).
Related:  app/models/product_orders.py (ProducerOrderWindow, the settings
          columns), app/routers/product_order_offer.py (the order menu),
          tests/test_meh3262_order_windows.py (frozen-clock cases at both
          DST switches)
History:  MEH-3262 (creation; stage 2a of MEH-3216); MEH-3296 (holidays)

Every slot is computed on the Israel clock and returned as naive UTC, the
form the repo stores (`product_orders.slot_start`).
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Protocol
from uuid import UUID

from app.services.hebrew_calendar import rest_windows
from app.utils.clock import ISRAEL_TZ

SLOT_HORIZON_DAYS = 14
# MEH-4012: a product ordered weeks ahead (a cake, a holiday tray) moves the
# horizon out to a week past its lead, never beyond two months.
SLOT_HORIZON_MAX_DAYS = 60
LEAD_DAYS_TO_CHOOSE_FROM = 7


def horizon_days(longest_lead_days: int | None) -> int:
    """How many Israel days ahead slots are offered: 14, or a week past the
    longest product lead on the menu, capped at 60 (MEH-4012)."""
    lead = longest_lead_days or 0
    return min(
        SLOT_HORIZON_MAX_DAYS, max(SLOT_HORIZON_DAYS, lead + LEAD_DAYS_TO_CHOOSE_FROM)
    )


# Sapir's decision of 14/11, on the strictest reading of the retail rule: an
# order that contains alcohol is never handed over between 23:00 and 07:00.
ALCOHOL_NIGHT_STARTS = time(23, 0)
ALCOHOL_NIGHT_ENDS = time(7, 0)


class WindowLike(Protocol):
    # 0 = Sunday ... 6 = Saturday, the convention of `producers.order_window`
    # and lib/order-window-status.js ("index 0 means Sunday on every axis").
    weekday: int
    start_time: time
    end_time: time
    fulfilment: str
    # MEH-4172 rows also carry `location_id` / `zone_name` (the place); read
    # with getattr so a window without them is a whole-business window.


@dataclass(frozen=True)
class SlotRules:
    """The settings a slot depends on, detached from the ORM row."""

    slot_minutes: int
    lead_time_hours: int
    shabbat_observant: bool


@dataclass(frozen=True)
class ClosedDays:
    """The owner's existing calendar, applied to hand-over days.

    `dates` are the `special_hours` keys whose `ranges` is empty — the days
    she marked closed. `until` is the last day of her vacation; `open_ended`
    is a vacation with no return date, during which nothing is offered.
    """

    dates: frozenset[date] = frozenset()
    until: date | None = None
    open_ended: bool = False

    def covers(self, day: date) -> bool:
        if self.open_ended or day in self.dates:
            return True
        return self.until is not None and day <= self.until


def israel_weekday(day: date) -> int:
    """0 = Sunday ... 6 = Saturday. `date.weekday()` is Monday-first."""
    return (day.weekday() + 1) % 7


@dataclass(frozen=True)
class Slot:
    start: datetime  # naive UTC
    end: datetime  # naive UTC
    fulfilment: str
    # False when the slot touches the night hours: the buyer may still pick it
    # for an order without alcohol.
    alcohol_ok: bool
    # MEH-4180: the window's place, so two points at one hour are two slots.
    location_id: UUID | None = None
    zone_name: str | None = None

    def place(self) -> tuple[str, str]:
        """A sortable key for the place; ("", "") = no place."""
        return (str(self.location_id or ""), self.zone_name or "")


def is_rest_time(local_start: datetime, local_end: datetime) -> bool:
    """Whether an Israel-clock slot touches Shabbat or a festival.

    MEH-3296: the windows come from the Hebrew calendar (hebrew_calendar), the
    same wide margin as before — 14:00 on the eve to 21:00 on the day.
    # DO NOT replace this with a typed list of dates — holidays are computed.
    """
    start = local_start.replace(tzinfo=None)
    end = local_end.replace(tzinfo=None)
    return any(
        start < closes and end > opens
        for opens, closes in rest_windows(start.date(), end.date())
    )


def _touches_alcohol_night(local_start: datetime, local_end: datetime) -> bool:
    return (
        local_start.time() < ALCOHOL_NIGHT_ENDS
        or local_end.time() > ALCOHOL_NIGHT_STARTS
    )


def _to_naive_utc(local: datetime) -> datetime:
    return local.astimezone(UTC).replace(tzinfo=None)


def _day_slots(
    day: date, window: WindowLike, rules: SlotRules, earliest: datetime
) -> list[Slot]:
    step = timedelta(minutes=rules.slot_minutes)
    cursor = datetime.combine(day, window.start_time, tzinfo=ISRAEL_TZ)
    window_end = datetime.combine(day, window.end_time, tzinfo=ISRAEL_TZ)
    slots: list[Slot] = []
    # Wall-clock arithmetic: both ends carry the same tzinfo, so `cursor +
    # step` moves the hands of the clock, which is what a window means.
    while cursor + step <= window_end:
        local_end = cursor + step
        start_utc, end_utc = _to_naive_utc(cursor), _to_naive_utc(local_end)
        usable = (
            # On the two clock-change nights a wall-clock hour is not a real
            # hour: the skipped one lasts zero minutes, the repeated one two
            # hours. A slot is offered only when it really lasts its length.
            end_utc - start_utc == step
            and start_utc >= earliest
            and not (rules.shabbat_observant and is_rest_time(cursor, local_end))
        )
        if usable:
            slots.append(
                Slot(
                    start=start_utc,
                    end=end_utc,
                    fulfilment=window.fulfilment,
                    alcohol_ok=not _touches_alcohol_night(cursor, local_end),
                    location_id=getattr(window, "location_id", None),
                    zone_name=getattr(window, "zone_name", None),
                )
            )
        cursor = local_end
    return slots


def compute_slots(
    windows: list[WindowLike],
    rules: SlotRules,
    now_utc: datetime,
    closed: ClosedDays | None = None,
    horizon: int = SLOT_HORIZON_DAYS,
) -> list[Slot]:
    """Every slot the business offers from `now` over the next `horizon`
    Israel days (14 unless a long product lead widens it, horizon_days).

    `now_utc` is naive UTC (`utc_now()`). A slot is offered only when it
    starts at least `lead_time_hours` from now.
    """
    earliest = now_utc + timedelta(hours=rules.lead_time_hours)
    today = now_utc.replace(tzinfo=UTC).astimezone(ISRAEL_TZ).date()
    slots: list[Slot] = []
    for offset in range(horizon):
        day = today + timedelta(days=offset)
        if closed is not None and closed.covers(day):
            continue
        for window in windows:
            if window.weekday == israel_weekday(day):
                slots.extend(_day_slots(day, window, rules, earliest))
    # MEH-4180: one slot per hour, kind and place. Two windows of the same
    # place that overlap still give that hour once.
    unique = {(s.start, s.fulfilment, s.place()): s for s in slots}
    return sorted(unique.values(), key=lambda s: (s.start, s.fulfilment, s.place()))
