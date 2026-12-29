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
History:  MEH-3262 (creation; stage 2a of MEH-3216); MEH-3296 (holidays); MEH-4012 (day orders);
          MEH-4467 (a date with shorter hours)

Every slot is computed on the Israel clock and returned as naive UTC, the
form the repo stores (`product_orders.slot_start`).
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from types import SimpleNamespace
from typing import Any, Protocol
from uuid import UUID

from app.models.utc_datetime import as_utc
from app.services.hebrew_calendar import is_rest_day, rest_windows
from app.utils.clock import ISRAEL_TZ

SLOT_HORIZON_DAYS = 14
# MEH-4012: a product ordered weeks ahead (a cake, a holiday tray) moves the
# horizon out to a week past its lead, never beyond two months.
SLOT_HORIZON_MAX_DAYS = 60
LEAD_DAYS_TO_CHOOSE_FROM = 7


def horizon_days(longest_lead_days: int | None, chosen_days: int | None = None) -> int:
    """How many Israel days ahead slots are offered: the business's own choice
    (14 to 60, `producer_order_settings.horizon_days`), or a week past the
    longest product lead on the menu if that is further, capped at 60
    (MEH-4012)."""
    lead = longest_lead_days or 0
    chosen = chosen_days or SLOT_HORIZON_DAYS
    return min(SLOT_HORIZON_MAX_DAYS, max(chosen, lead + LEAD_DAYS_TO_CHOOSE_FROM))


# MEH-4012: a day order with no window to take its hours from is stored as
# this daytime span on the Israel clock. Not midnight to midnight: lead time,
# the answer deadline, the «מחר» reminder and repeats all read slot_start as a
# moment, and 00:00 would fire them at night or a day early. The agreed hour
# goes in product_orders.handover_start/end.
DAY_SPAN_STARTS = time(8, 0)
DAY_SPAN_ENDS = time(20, 0)
TIME_MODE_DAY = "day"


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
    # MEH-4012: "slots" (an hour from the windows) or "day" (a day only).
    time_mode: str = "slots"


def rules_of(row: object, lead_time_hours: int | None = None) -> SlotRules:
    """The SlotRules of a `producer_order_settings` row (read with getattr, so
    this module stays free of the ORM). `lead_time_hours` overrides the row's:
    the business proposing a time is bound by no notice (0)."""
    lead = (
        getattr(row, "lead_time_hours") if lead_time_hours is None else lead_time_hours
    )
    return SlotRules(
        slot_minutes=int(getattr(row, "slot_minutes")),
        lead_time_hours=int(lead),
        shabbat_observant=bool(getattr(row, "shabbat_observant")),
        time_mode=str(getattr(row, "time_mode", None) or "slots"),
    )


Hours = tuple[tuple[time, time], ...]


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
    # MEH-4467: the dates with shorter hours, each as (that weekday's usual
    # hours, that date's hours).
    short: Mapping[date, tuple[Hours, Hours]] = field(default_factory=dict)

    def covers(self, day: date) -> bool:
        if self.open_ended or day in self.dates:
            return True
        return self.until is not None and day <= self.until

    def cuts(self, slot: "Slot") -> bool:
        """MEH-4467: whether shorter hours on a date take this time away: the
        part of it that falls in the usual hours is not open on that date. A
        hand-over the business set outside its usual hours was never tied to
        them, and stays."""
        start = slot.start.astimezone(ISRAEL_TZ)
        if start.date() not in self.short:
            return False
        usual, that_day = self.short[start.date()]
        begins, ends = start.time(), slot.end.astimezone(ISRAEL_TZ).time()
        shared = [
            (max(begins, opens), min(ends, closes))
            for opens, closes in usual
            if begins < closes and opens < ends
        ]
        return any(
            not any(opens <= first and last <= closes for opens, closes in that_day)
            for first, last in shared
        )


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


def _day_slots(
    day: date, window: WindowLike, rules: SlotRules, earliest: datetime
) -> list[Slot]:
    cursor = datetime.combine(day, window.start_time, tzinfo=ISRAEL_TZ)
    window_end = datetime.combine(day, window.end_time, tzinfo=ISRAEL_TZ)
    if window_end <= cursor:
        return []
    # Hours shorter than one slot (10:00-11:00 with slots of two hours) are one
    # slot of their own length. They used to give none: the card said «saved»
    # and no customer could ever pick that day (MEH-4467).
    step = min(timedelta(minutes=rules.slot_minutes), window_end - cursor)
    slots: list[Slot] = []
    # Wall-clock arithmetic: both ends carry the same tzinfo, so `cursor +
    # step` moves the hands of the clock, which is what a window means.
    while cursor + step <= window_end:
        local_end = cursor + step
        start_utc, end_utc = as_utc(cursor), as_utc(local_end)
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


def windows_for(rules: SlotRules, windows: list[Any]) -> list[Any]:
    """MEH-4012: the windows slots are cut from. A day-mode business with no
    pickup window hands over by pickup on any day (DAY_SPAN, no place), so
    order_places.expand_to_points can still spread it over her pickup points;
    her delivery windows, if any, stay as they are. Delivery always needs a
    window: its zone and price are set per window."""
    if rules.time_mode != TIME_MODE_DAY or any(
        w.fulfilment == "pickup" for w in windows
    ):
        return windows
    return list(windows) + [
        SimpleNamespace(
            weekday=weekday,
            start_time=DAY_SPAN_STARTS,
            end_time=DAY_SPAN_ENDS,
            fulfilment="pickup",
            location_id=None,
            zone_name=None,
        )
        for weekday in range(7)
    ]


def _day_order_slots(
    day: date, windows: list[WindowLike], rules: SlotRules, earliest: datetime
) -> list[Slot]:
    """MEH-4012: one slot per window of that weekday, spanning the whole
    window; with no windows at all, one pickup slot over DAY_SPAN at the
    business's own address (windows_for). Rest days go by date (hebrew_calendar.is_rest_day: Friday and a
    festival eve stay open, the business agrees a morning hour); the lead time
    by the span's start, like an hour slot, so every reader of slot_start
    (answer deadline, «מחר» reminder, cancel cutoff) keeps working."""
    if rules.shabbat_observant and is_rest_day(day):
        return []
    # One span per kind and place: two windows of one weekday at the same
    # place are one day to pick, not two (the hour is agreed later).
    spans: dict[tuple[str, Any, Any], tuple[time, time]] = {}
    for w in windows_for(rules, windows):
        if w.weekday != israel_weekday(day) or w.end_time <= w.start_time:
            continue
        key = (
            w.fulfilment,
            getattr(w, "location_id", None),
            getattr(w, "zone_name", None),
        )
        known = spans.get(key)
        spans[key] = (
            (w.start_time, w.end_time)
            if known is None
            else (min(known[0], w.start_time), max(known[1], w.end_time))
        )
    slots: list[Slot] = []
    for (fulfilment, location_id, zone_name), (starts, ends) in spans.items():
        local_start = datetime.combine(day, starts, tzinfo=ISRAEL_TZ)
        local_end = datetime.combine(day, ends, tzinfo=ISRAEL_TZ)
        start_utc, end_utc = as_utc(local_start), as_utc(local_end)
        if start_utc < earliest:
            continue
        slots.append(
            Slot(
                start=start_utc,
                end=end_utc,
                fulfilment=fulfilment,
                # The agreed hour is checked against the alcohol night when
                # it is set (product_order_handover.set_handover).
                alcohol_ok=True,
                location_id=location_id,
                zone_name=zone_name,
            )
        )
    slots.sort(key=lambda slot: (slot.start, slot.fulfilment))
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

    `now_utc` is `utc_now()`; a naive value is taken as UTC (MEH-4443 C3:
    slots are aware, and a caller or a frozen test clock may still pass a
    naive one). A slot is offered only when it starts at least
    `lead_time_hours` from now.
    """
    now_utc = as_utc(now_utc)
    earliest = now_utc + timedelta(hours=rules.lead_time_hours)
    today = as_utc(now_utc).astimezone(ISRAEL_TZ).date()
    slots: list[Slot] = []
    for offset in range(horizon):
        day = today + timedelta(days=offset)
        if closed is not None and closed.covers(day):
            continue
        if rules.time_mode == TIME_MODE_DAY:
            slots.extend(_day_order_slots(day, windows, rules, earliest))
            continue
        for window in windows:
            if window.weekday == israel_weekday(day):
                slots.extend(
                    slot
                    for slot in _day_slots(day, window, rules, earliest)
                    if closed is None or not closed.cuts(slot)
                )
    # MEH-4180: one slot per hour, kind and place. Two windows of the same
    # place that overlap still give that hour once.
    unique = {(s.start, s.fulfilment, s.place()): s for s in slots}
    return sorted(unique.values(), key=lambda s: (s.start, s.fulfilment, s.place()))
