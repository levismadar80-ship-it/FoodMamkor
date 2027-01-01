# guard-ok: mypy --strict reads this file through product_order_repeat.py, which imports it and is in [tool.mypy].files
"""
Module:   email_dates
Purpose:  The one way a customer email writes a day: «יום שישי, 08.01.2027».
          Before it, the same day read «8.1» in group buys and «08.01.2027»
          without a weekday in events and bags (Fable's check, 24/12/2026).
Touches:  nothing (pure string building).
Does NOT: convert time zones; the caller passes an Israel day.
Related:  services/hour_ranges.py (the hours beside it), registration_emails.py,
          group_buy_pickup_text.py, rescue_no_show.py. An order email
          names a near day, without the year: product_order_outbox._day.
History:  MEH-4467 (creation)
"""

from datetime import date, time

# Python's weekday(): Monday = 0.
_DAYS = ("שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת", "ראשון")


def day_he(day: date | None) -> str:
    """«יום שישי, 08.01.2027»; "" without a date."""
    if day is None:
        return ""
    return f"יום {_DAYS[day.weekday()]}, {day:%d.%m.%Y}"


HEBREW_MONTHS = (
    "ינואר",
    "פברואר",
    "מרץ",
    "אפריל",
    "מאי",
    "יוני",
    "יולי",
    "אוגוסט",
    "ספטמבר",
    "אוקטובר",
    "נובמבר",
    "דצמבר",
)


def in_sentence_he(day: date, at: time | None) -> str:
    """A near day inside a sentence, as Sapir approved it on 29/12/2026:
    «ביום שלישי, 5 בינואר, בשעה 18:00»; no hour, no «בשעה»."""
    text = f"ביום {_DAYS[day.weekday()]}, {day.day} ב{HEBREW_MONTHS[day.month - 1]}"
    return text + (f", בשעה {at:%H:%M}" if at else "")


def day_time_he(day: date, at: time | None) -> str:
    """«יום שישי, 08.01.2027, 10:00»; the day alone when there is no hour."""
    return day_he(day) + (f", {at:%H:%M}" if at else "")
