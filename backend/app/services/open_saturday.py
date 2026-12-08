"""
Module:   open_saturday
Purpose:  «פתוח בשבת» (?open_saturday=true on GET /producers, MEH-4475): a
          business whose own hours, or the hours of one of its locations,
          give a time on Saturday, or whose weekly order window has Saturday.
          Also `opens_on_saturday`, the same answer for one loaded business,
          which the list row carries so the chip can count matches.
Touches:  producers (read: opening_hours, order_window), producer_locations
          (read: opening_hours).
Does NOT: ask the business anything new, or guess: no hours and no order
          window = no match. A day with no time («שבת סגור») is not a match.
Related:  app/services/chat_business_context.py (_parse_hours, the same week
          the chat reads), app/services/cuisine_filter.py
          (apply_declared_filters calls this), frontend/lib/filter-taxonomy.js
          (open_saturday axis).
History:  MEH-4475 (creation; Sapir 08/12/2026, Easy's «פתוח בשבת» filter).
"""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy import ColumnElement, or_

from app.models import Producer
from app.models.catalog import ProducerLocation

# The hours editor writes «Sun-Thu 09:00-18:00, Sat 10:00-14:00»; older rows
# are Hebrew («ראשון-שבת 09:00-18:00»). A range never wraps (the parser refuses
# «Fri-Sun»), so Saturday is open exactly when a Saturday token is followed by
# a time. Two spellings of one pattern: Python `re` and PostgreSQL ARE.
_SAT_PY = re.compile(r"\bsat[a-z]*\s*:?\s*[0-9]|שבת\s*:?\s*[0-9]", re.IGNORECASE)
_SAT_SQL = r"\msat[a-z]*\s*:?\s*[0-9]|שבת\s*:?\s*[0-9]"


def hours_open_saturday(hours: str | None) -> bool:
    """Whether a free-text hours string gives a time on Saturday."""
    return bool(hours and _SAT_PY.search(hours))


def opens_on_saturday(producer: Any) -> bool:
    """The list row's flag: the same three sources as the SQL condition."""
    if hours_open_saturday(getattr(producer, "opening_hours", None)):
        return True
    window = getattr(producer, "order_window", None)
    if isinstance(window, dict) and window.get("saturday"):
        return True
    locations = producer.__dict__.get("locations")  # never lazy-load in a list
    return any(hours_open_saturday(loc.opening_hours) for loc in locations or [])


def open_saturday_condition() -> ColumnElement[bool]:
    """?open_saturday=true. Only `true` is offered: «not open on Saturday»
    would mix businesses that close with ones that never said."""
    cond: ColumnElement[bool] = or_(
        Producer.opening_hours.op("~*")(_SAT_SQL),
        # An empty day («saturday": []) is closed, as `opens_on_saturday` reads it.
        Producer.order_window["saturday"].astext.notin_(["[]", "{}"]),
        Producer.locations.any(ProducerLocation.opening_hours.op("~*")(_SAT_SQL)),
    )
    return cond


def apply_open_saturday(q: Any, count_q: Any, filters: dict[str, Any]) -> tuple[Any, Any]:
    """Both queries unchanged unless ?open_saturday=true."""
    if not filters.get("open_saturday"):
        return q, count_q
    cond = open_saturday_condition()
    return q.filter(cond), count_q.filter(cond)
