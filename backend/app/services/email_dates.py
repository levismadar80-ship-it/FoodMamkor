# guard-ok: mypy --strict reads this file through product_order_repeat.py, which imports it and is in [tool.mypy].files
"""
Module:   email_dates
Purpose:  A day with its year, for an email about a week ahead (the weekly
          order): «יום שישי, 08.01.2027» (Fable's check, 24/12/2026). An order
          email names a near day, without the year: product_order_outbox._day.
Touches:  nothing (pure string building).
Does NOT: convert time zones. The caller passes an Israel day.
Related:  services/email_layout.py (the frame of every email)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

from datetime import date

_DAYS = ("שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת", "ראשון")


def day_he(day: date) -> str:
    """«יום שישי, 08.01.2027»."""
    return f"יום {_DAYS[day.weekday()]}, {day:%d.%m.%Y}"
