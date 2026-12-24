# guard-ok: mypy --strict reads this file through product_order_repeat.py, which imports it and is in [tool.mypy].files
"""
Module:   email_dates
Purpose:  One way to write a day in an email: «יום שישי, 08.01.2027», the same
          form as the site's, with the weekday (Fable's check, 24/12/2026).
Touches:  nothing (pure string building).
Does NOT: convert time zones. The caller passes an Israel day and hour.
Related:  services/email_layout.py (the frame of every email)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

from datetime import date, time

_DAYS = ("שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת", "ראשון")


def day_he(day: date) -> str:
    """«יום שישי, 08.01.2027»."""
    return f"יום {_DAYS[day.weekday()]}, {day:%d.%m.%Y}"


def day_time_he(day: date, at: time) -> str:
    """«יום שישי, 08.01.2027, 10:00»."""
    return f"{day_he(day)}, {at:%H:%M}"
