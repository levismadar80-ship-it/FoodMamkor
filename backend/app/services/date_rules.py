"""
Module:   date_rules
Purpose:  One rule for "an event or experience date may not be in the past"
          (D6 of the 14/11 grill retro, MEH-3224), read by both routers, and
          one answer to "did it start already" (``has_started``, ``is_over``)
          for sign-ups, cancel emails and the billing ledger (MEH-4467).
Touches:  nothing — pure.
Does NOT: check group buys (group_buys.py already refuses a past deadline) or
          hide past items (the listings filter on event_date >= today).
Related:  backend/app/routers/events.py create_event / update_event ·
          backend/app/routers/experiences.py submit_experience /
          update_experience · app/utils/clock.py::israel_today ·
          registrations.py · booking_cancellations.py · billing_ledger.py ·
          experience_sessions.py
History:  MEH-3224 (creation) · MEH-4467 (has_started, is_over)
"""

from datetime import date, time
from typing import Any

from fastapi import HTTPException

from app.utils.clock import israel_now, israel_today

# Sapir approves this wording (copy table, 14/11). Gender-neutral (ADR-037).
PAST_DATE_DETAIL = "התאריך כבר עבר. יש לבחור תאריך מהיום והלאה"
PAST_TIME_DETAIL = "השעה הזאת כבר עברה היום. יש לבחור שעה מאוחרת יותר או תאריך אחר"


def has_started(day: date, at: time | None) -> bool:
    """MEH-3288: past day, or today at/after its start time (Israel clock).

    No start time = the whole day stays open."""
    today = israel_today()
    if day != today:
        return day < today
    return at is not None and israel_now().time() >= at


def is_under_way(item: Any) -> bool:
    """MEH-4467: it started today and its end time is still ahead, so guests may
    be on their way. An item with no end time is never «under way»."""
    end = getattr(item, "end_time", None)
    return bool(
        end is not None
        and item.event_date == israel_today()
        and has_started(item.event_date, item.event_time)
        and israel_now().time() < end
    )


def is_over(item: Any) -> bool:
    """An event or experience with nothing left to come: it started, and a
    course (whose own date is its FIRST meeting) started its last one. Says
    nothing about a recurring experience, which its first date never ends."""
    meetings = getattr(item, "course_meetings", None)
    if meetings:
        last = meetings[-1]
        return has_started(
            date.fromisoformat(str(last["date"])), time.fromisoformat(str(last["time"]))
        )
    return item.event_date is None or has_started(item.event_date, item.event_time)


def past_date_problem(
    new_date: date | None,
    old_date: date | None = None,
    *,
    at: time | None = None,
    old_at: time | None = None,
) -> str | None:
    """The Hebrew 422 detail when ``new_date`` is before today in Israel, or is
    today at an hour ``at`` that has passed (MEH-4467).

    ``old_date`` is the stored value on an edit: re-sending the date an event
    already has is not a change, so an edit to a past event's title still
    saves (the dashboard form re-sends every field). An event that started
    today can still have its hour corrected. Today is allowed — an event later
    this evening is a real event.
    """
    if new_date is None or (new_date, at) == (old_date, old_at):
        return None
    if new_date == old_date and has_started(new_date, old_at):
        return None
    if new_date < israel_today():
        return PAST_DATE_DETAIL
    return PAST_TIME_DETAIL if has_started(new_date, at) else None


def refuse_past_date(
    new_date: date | None,
    old_date: date | None = None,
    *,
    at: time | None = None,
    old_at: time | None = None,
) -> None:
    """``past_date_problem`` as the routers use it: raise the 422, or return."""
    problem = past_date_problem(new_date, old_date, at=at, old_at=old_at)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
