# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4821)
"""
Module:   store_hours
Purpose:  The shop's opening hours, read from the owner's text: is it open at a
          moment, and when does it open next. The one reader on the server.
Touches:  nothing. Callers pass the text and the moment.
Does NOT: know vacations or opening days (chat_business_context.facts asks
          those first), or the hours of orders (product_order_slots).
Related:  frontend/lib/hours.js parseHours (the same grammar) and
          frontend/lib/store-open-status.js (the same two answers), held
          together by tests/fixtures/store_hours_cases.json.
History:  MEH-3481 / MEH-3504 in chat_business_context; MEH-4821 (own file;
          the two sides read the same text differently).
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import NamedTuple

_DAY = 24 * 60
_WEEK = 7 * _DAY
_DAYS_EN = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
_RANGE = r"\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}"
# English as hours.js ENTRY_RE: no spaces inside a range.
_EN_RANGE = r"\d{1,2}:\d{2}-\d{1,2}:\d{2}"
_EN_ENTRY = re.compile(
    rf"^([A-Za-z]+)(?:-([A-Za-z]+))?\s+({_EN_RANGE}(?:\s+{_EN_RANGE})*)$"
)
_HE_LETTERS = "אבגדהוש"
_HE_DAY = rf"([{_HE_LETTERS}])['׳’]?"
_HE_ENTRY = re.compile(
    rf"^{_HE_DAY}(?:\s*[-–]\s*{_HE_DAY})?\s+({_RANGE}(?:\s+{_RANGE})*)$"
)
# A day or a span with no hours: «ג', ה'» before «ו' 07:00-13:00».
_HE_DAYS_ONLY = re.compile(rf"^{_HE_DAY}(?:\s*[-–]\s*{_HE_DAY})?$")
_RANGE_PARTS = re.compile(r"(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})")
_HEBREW = re.compile(r"[א-ת]")
# weekday (Sun=0) → [(open, close) in minutes]; past midnight, close is over 24:00
Hours = dict[int, list[tuple[int, int]]]


class Week(NamedTuple):
    hours: Hours
    # False = part of the text was not read, so a day or an hour that is missing
    # here is not known to be closed.
    whole: bool


def _ranges(text: str) -> list[tuple[int, int]] | None:
    out = []
    for oh, om, ch, cm in _RANGE_PARTS.findall(text):
        o, c = int(oh) * 60 + int(om), int(ch) * 60 + int(cm)
        if int(om) >= 60 or int(cm) >= 60 or o >= _DAY or c > _DAY or c == o:
            return None
        out.append((o, c + _DAY if c < o else c))
    return out


def _join_day(hours: Hours, day: int, ranges: list[tuple[int, int]]) -> None:
    """A second group for the same day: hours apart from the first join it (a
    second shift), hours that overlap it correct it. Twin: addRanges, hours.js."""
    before = hours.get(day, [])
    overlaps = any(a < d and c < b for a, b in before for c, d in ranges)
    hours[day] = list(ranges) if overlaps else sorted([*before, *ranges])


def _he_entry(entry: str) -> tuple[int, int, str] | None:
    m = _HE_ENTRY.match(entry)
    if not m:
        return None
    start = _HE_LETTERS.index(m.group(1))
    end = _HE_LETTERS.index(m.group(2)) if m.group(2) else start
    return start, end, m.group(3)


def _he_week(entries: list[str]) -> Week | None:
    """All or nothing: «ו' בתיאום» must not read as a closed Friday."""
    hours: Hours = {}
    waiting: list[str] = []  # days written before the hours they share
    for entry in entries:
        if _HE_DAYS_ONLY.match(entry):
            waiting.append(entry)
            continue
        own = _he_entry(entry)
        ranges = _ranges(own[2]) if own else None
        if own is None or ranges is None:
            return None
        for parsed in [*(_he_entry(f"{days} {own[2]}") for days in waiting), own]:
            if parsed is None or parsed[1] < parsed[0]:
                return None
            for day in range(parsed[0], parsed[1] + 1):
                _join_day(hours, day, ranges)
        waiting = []
    return None if waiting or not hours else Week(hours, whole=True)


def _en_week(entries: list[str]) -> Week | None:
    """A group it cannot read is skipped, and the week is then not whole."""
    hours: Hours = {}
    whole = True
    for entry in entries:
        m = _EN_ENTRY.match(entry)
        first = m.group(1).lower() if m else ""
        last = (m.group(2) or first).lower() if m else ""
        if m is None or first not in _DAYS_EN or last not in _DAYS_EN:
            whole = False
            continue
        ranges = _ranges(m.group(3))
        if ranges is None:
            return None  # «25:00» is not a time
        start, end = _DAYS_EN.index(first), _DAYS_EN.index(last)
        if end < start:  # «Thu-Sun»: only its first day is sure
            whole, end = False, start
        for day in range(start, end + 1):
            _join_day(hours, day, ranges)
    return Week(hours, whole) if hours else None


def read_week(raw: str | None) -> Week | None:
    """The week this text states, or None when nothing in it can be read."""
    if not raw:
        return None
    entries = [e.strip() for e in raw.split(",") if e.strip()]
    return _he_week(entries) if _HEBREW.search(raw) else _en_week(entries)


def _week_index(now: datetime) -> int:
    return (now.weekday() + 1) % 7  # Python Mon=0 → Sun=0


def _is_open(hours: Hours, now: datetime) -> bool:
    at = _week_index(now) * _DAY + now.hour * 60 + now.minute
    return any(
        day * _DAY + o <= moment < day * _DAY + c
        for day, ranges in hours.items()
        for o, c in ranges
        for moment in (at, at + _WEEK)  # Saturday night runs into Sunday
    )


def open_now(raw: str | None, now: datetime) -> bool | None:
    """True inside hours it read; False only when it read the whole text; None
    when it cannot tell."""
    week = read_week(raw)
    if week is None:
        return None
    return _is_open(week.hours, now) or (False if week.whole else None)


_DAY_NAMES_HE = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"]


def next_opening(
    raw: str | None, now: datetime, closed: frozenset[date] = frozenset()
) -> str | None:
    """MEH-3504: the next opening from now, e.g. «ראשון 07:00» (or «היום 07:00»),
    computed here so the model never works out the week itself. None when part of
    the text cannot be read, or when the business is open now. `closed` are the
    dates the owner marked closed (MEH-4821): none of them opens."""
    week = read_week(raw)
    if week is None or not week.whole:
        return None
    if now.date() not in closed and _is_open(week.hours, now):
        return None
    today, minute = _week_index(now), now.hour * 60 + now.minute
    # Two weeks: a shop open one day a week whose next day is marked closed.
    for ahead in range(14):
        date_then = now.date() + timedelta(days=ahead)
        if date_then in closed:
            continue
        day = (today + ahead) % 7
        starts = [o for o, _ in week.hours.get(day, []) if ahead > 0 or o > minute]
        if starts:
            o = min(starts)
            when = {0: "היום", 1: "מחר", 7: f"{_DAY_NAMES_HE[day]} הבא"}.get(
                ahead, _DAY_NAMES_HE[day]
            )
            if ahead > 7:
                when += f" {date_then.day}.{date_then.month}"
            return f"{when} {o // 60:02d}:{o % 60:02d}"
    return None
