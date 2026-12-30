"""
Module:   product_order_clock
Purpose:  The clock an order's timers run on: hours that are counted only
          outside Shabbat and the festivals (Sapir, 14/11: «שעון 24 השעות
          נעצר אז לכולם»), and the moment a rest window ends.
Touches:  Nothing. Pure functions of their arguments; aware UTC out, and a
          naive input is read as UTC (MEH-4443 C3: instants are aware in code).
Does NOT: decide what a timer is for (the 24-hour answer window, the 4-hour
          reminder): product_order_create / product_order_actions /
          product_order_outbox pass the hours. Does NOT know the calendar:
          hebrew_calendar does.
Related:  app/services/hebrew_calendar.py (rest_windows)
History:  MEH-3296 (creation; stage 3 of MEH-3216) · MEH-3956 (answer_deadline)
"""

from datetime import UTC, datetime, timedelta

from app.models.utc_datetime import as_utc
from app.services.hebrew_calendar import rest_windows
from app.utils.clock import ISRAEL_TZ

# A timer never runs for more than a few days, and the longest closed stretch
# (Rosh Hashana into Shabbat) is three days: a month of windows is plenty.
_LOOKAHEAD = timedelta(days=30)


def _to_utc(local_naive: datetime) -> datetime:
    return local_naive.replace(tzinfo=ISRAEL_TZ).astimezone(UTC)


def _windows_from(
    start_utc: datetime, span: timedelta
) -> list[tuple[datetime, datetime]]:
    """Rest windows as aware UTC pairs, from the one that contains or follows
    `start_utc` up to `start_utc + span`."""
    start_utc = as_utc(start_utc)
    local_day = start_utc.astimezone(ISRAEL_TZ).date()
    end_day = (start_utc + span).astimezone(ISRAEL_TZ).date()
    return [
        (_to_utc(opens), _to_utc(closes))
        for opens, closes in rest_windows(local_day, end_day)
        if _to_utc(closes) > start_utc
    ]


def rest_end_if_inside(at_utc: datetime) -> datetime | None:
    """When the rest window around `at_utc` ends, or None outside one."""
    # Four days: the longest closed stretch (Rosh Hashana into Shabbat) is
    # three, and a shorter look-ahead would return a window's first end.
    at_utc = as_utc(at_utc)
    for opens, closes in _windows_from(at_utc, timedelta(days=4)):
        if opens <= at_utc < closes:
            return closes
    return None


def business_rest_end(observant: bool, at_utc: datetime) -> datetime | None:
    """MEH-3296, MEH-4467: when an observant business opens again, if
    `at_utc` falls on Shabbat or a festival; None for any other business or
    hour. One rule for the order route, custom requests and the order menu,
    so the form can say it before the buyer fills it in."""
    return rest_end_if_inside(at_utc) if observant else None


def last_open_moment(observant: bool, at_utc: datetime) -> datetime:
    """Refs MEH-4069: the last moment before `at_utc` when a business takes an
    order: an observant one takes none on Shabbat or a festival, so a closing
    time that falls there is really the moment the rest begins."""
    at_utc = as_utc(at_utc)
    if not observant:
        return at_utc
    # A closing time at the very end of the rest leaves no moment after it.
    just_before = at_utc - timedelta(microseconds=1)
    for opens, closes in _windows_from(just_before, timedelta(days=4)):
        if opens <= just_before < closes:
            return opens
    return at_utc


def active_deadline(start_utc: datetime, hours: float) -> datetime:
    """`start_utc` plus `hours` of time outside every rest window.

    Real elapsed hours, not wall-clock ones: on the night the clock changes an
    hour is still sixty minutes. A start inside a window counts from its end.
    """
    start_utc = as_utc(start_utc)
    remaining = timedelta(hours=hours)
    cursor = start_utc
    for opens, closes in _windows_from(start_utc, remaining + _LOOKAHEAD):
        if cursor < opens:
            gap = opens - cursor
            if remaining <= gap:
                return cursor + remaining
            remaining -= gap
        cursor = max(cursor, closes)
    return cursor + remaining


def answer_deadline(
    start_utc: datetime, hours: float, slot_start: datetime
) -> datetime:
    """When a request lapses: `hours` of active time, but never after the
    slot it is for begins.

    MEH-3956: a Friday-evening order for Sunday 08:00 got «until Sunday 21:00»,
    since Shabbat does not count, though a confirm after the slot starts is
    refused (product_order_actions._check_confirmable). The same holds for the
    buyer's answer to a proposal: its slot is the proposed one.
    """
    return min(active_deadline(start_utc, hours), as_utc(slot_start))
