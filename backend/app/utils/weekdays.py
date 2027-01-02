"""
Module:   weekdays
Purpose:  The seven days as the code stores them and as Hebrew says them
          (every other module takes its tuple from here), and
          a product's days as a bitmask (MEH-3618): Sunday = 1 … Saturday =
          64, NULL = every day. Pure conversions, shared by the product
          schemas (the write check) and services/product_weekdays.py (the
          order check).
Touches:  Nothing — no I/O.
Does NOT: know the Israel clock or the DB (services/product_weekdays.py).
Related:  frontend/lib/product-weekdays.js (the same week, the same bits) ·
          scripts/server_lists.py (gives the site the stored names)
History:  MEH-3618 (creation); MEH-4467 (the day names, typed in 15 modules)
"""

from __future__ import annotations

from collections.abc import Iterable

DAYS_IN_WEEK = 7
ALL_DAYS_MASK = (1 << DAYS_IN_WEEK) - 1  # 127

NO_DAY_DETAIL = "צריך לבחור לפחות יום אחד שהמוצר זמין בו"

# Sunday = 0, as `order_window`, the bitmask below and `israel_weekday` count.
DAY_KEYS = (
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
)
DAY_NAMES_HE = ("ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת")
# The same two by Python's ``date.weekday()`` (Monday = 0).
DAY_KEYS_FROM_MONDAY = (*DAY_KEYS[1:], DAY_KEYS[0])
DAY_NAMES_HE_FROM_MONDAY = (*DAY_NAMES_HE[1:], DAY_NAMES_HE[0])

# Day names for text, by Python's ``date.weekday()`` (Monday = 0). One home
# for the tuple the holiday email and the slot-alert email both print (MEH-3216).
HEBREW_DAY_NAMES = (
    "יום שני",
    "יום שלישי",
    "יום רביעי",
    "יום חמישי",
    "יום שישי",
    "שבת",
    "יום ראשון",
)


def days_of(mask: int | None) -> list[int]:
    """0 = Sunday … 6 = Saturday, ascending. NULL = every day."""
    if mask is None:
        return list(range(DAYS_IN_WEEK))
    return [day for day in range(DAYS_IN_WEEK) if mask & (1 << day)]


def mask_of(days: Iterable[int]) -> int | None:
    """The mask of a set of days. Every day is NULL; no day is refused."""
    mask = 0
    for day in days:
        if not 0 <= day < DAYS_IN_WEEK:
            raise ValueError(f"not a weekday: {day}")
        mask |= 1 << day
    if mask == 0:
        raise ValueError(NO_DAY_DETAIL)
    return None if mask == ALL_DAYS_MASK else mask


def is_open(mask: int | None, weekday: int) -> bool:
    """Whether a product with this mask is made on this Sunday-first day."""
    return mask is None or bool(mask & (1 << weekday))


def weekdays_mask(value: int | None) -> int | None:
    """The write check: NULL stays NULL, 1..126 stays, 127 becomes NULL (one
    spelling of «every day»), 0 or anything outside the week is refused."""
    if value is None:
        return None
    if isinstance(value, bool) or not 0 < value <= ALL_DAYS_MASK:
        raise ValueError(NO_DAY_DETAIL)
    return None if value == ALL_DAYS_MASK else value
