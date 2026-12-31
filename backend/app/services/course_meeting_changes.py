# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   course_meeting_changes
Purpose:  What changed in a course's list of meetings, as a registrant reads it.
Touches:  nothing: words only.
Does NOT: send; booking_cancellations.py::notify_course_changed does.
Related:  services/booking_cancellations.py
"""

from datetime import date
from typing import Any

from app.services.buyer_language import booking_words, day_in


def meeting_changes(
    old: list[dict[str, Any]], new: list[dict[str, Any]], locale: str
) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """MEH-4467: (the new list, the meetings that are off). As many meetings as
    before → meeting 2 names what meeting 2 was; otherwise a new one is marked
    «מפגש חדש» and the ones that went are listed."""
    words = booking_words(locale)

    def line(m: dict[str, Any]) -> str:
        return f"{day_in(locale, date.fromisoformat(str(m['date'])))}, {m['time']}"

    before, after = [line(m) for m in old], [line(m) for m in new]
    if len(before) == len(after):
        pairs = zip(before, after, strict=True)
        return tuple(
            a if a == b else words.SIGNUP_INSTEAD.format(new=a, old=b) for b, a in pairs
        ), ()
    return (
        tuple(
            x if x in before else words.COURSE_NEW_MEETING.format(when=x) for x in after
        ),
        tuple(x for x in before if x not in after),
    )
