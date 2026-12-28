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

from sqlalchemy import and_, ColumnElement, func, or_

from app.models import Producer
from app.models.catalog import ProducerLocation

# The hours editor writes «Sun-Thu 09:00-18:00, Sat 10:00-14:00»; older rows
# are Hebrew: whole words («ראשון-שבת 09:00-18:00», «בשבת 10:00») or single
# letters as frontend/lib/hours.js reads them («ו' 06:30-13:00, ש' 09:00»).
# A range never wraps (the parser refuses «Fri-Sun»), so Saturday is open
# exactly when a Saturday token is followed by a time. «ערב שבת» is Friday and
# is removed first; «מוצאי שבת 20:00» is Saturday evening and counts.
#
# The SAME pattern text runs in Python `re` and PostgreSQL ARE, so the card's
# flag and the filter cannot disagree (tests/test_meh4475_open_saturday.py
# runs one corpus through both). That is why there is no \s (Python matches a
# no-break space with it, Postgres does not) and no lookbehind (Postgres has
# none): the gap is spelled out, NBSP included.
_GAP = "[ \t\u00a0:.,/\\-–]*"
_FRIDAY_EVE = "ערב[ \t\u00a0]*שבת"
_SAT_EN_PY = r"\bsat(?:urdays?)?\b"
_SAT_EN_SQL = r"\msat(urdays?)?\M"
_SAT_HE = "שבת|(^|[^א-ת])ש['׳’]"
_SAT_PY = re.compile(f"(?:{_SAT_EN_PY}|{_SAT_HE}){_GAP}[0-9]", re.IGNORECASE)
_SAT_SQL = f"({_SAT_EN_SQL}|{_SAT_HE}){_GAP}[0-9]"
_FRIDAY_EVE_PY = re.compile(_FRIDAY_EVE)


def hours_open_saturday(hours: str | None) -> bool:
    """Whether a free-text hours string gives a time on Saturday."""
    return bool(hours and _SAT_PY.search(_FRIDAY_EVE_PY.sub("", hours)))


def opens_on_saturday(producer: Any) -> bool:
    """The list row's flag: the same three sources as the SQL condition."""
    if hours_open_saturday(getattr(producer, "opening_hours", None)):
        return True
    window = getattr(producer, "order_window", None)
    # Open only on a non-empty list of windows, as the SQL side reads it.
    day = window.get("saturday") if isinstance(window, dict) else None
    if isinstance(day, list) and day:
        return True
    # Called from ProducerListOut's validator: `locations` is the validated
    # list (the list query selectinloads it), never a lazy ORM attribute.
    locations = getattr(producer, "locations", None)
    return any(hours_open_saturday(loc.opening_hours) for loc in locations or [])


def _sql_hours_open_saturday(column: Any) -> ColumnElement[bool]:
    without_friday_eve = func.regexp_replace(column, _FRIDAY_EVE, "", "g")
    return without_friday_eve.op("~*")(_SAT_SQL)


def open_saturday_condition() -> ColumnElement[bool]:
    """?open_saturday=true. Only `true` is offered: «not open on Saturday»
    would mix businesses that close with ones that never said."""
    cond: ColumnElement[bool] = or_(
        _sql_hours_open_saturday(Producer.opening_hours),
        # Open only on a non-empty array of windows, as `opens_on_saturday`
        # reads it; `[]`, `{}`, `false` or a string are closed.
        and_(
            func.jsonb_typeof(Producer.order_window["saturday"]) == "array",
            func.jsonb_array_length(Producer.order_window["saturday"]) > 0,
        ),
        Producer.locations.any(
            _sql_hours_open_saturday(ProducerLocation.opening_hours)
        ),
    )
    return cond


def apply_open_saturday(
    q: Any, count_q: Any, filters: dict[str, Any]
) -> tuple[Any, Any]:
    """Both queries unchanged unless ?open_saturday=true."""
    if not filters.get("open_saturday"):
        return q, count_q
    cond = open_saturday_condition()
    return q.filter(cond), count_q.filter(cond)
