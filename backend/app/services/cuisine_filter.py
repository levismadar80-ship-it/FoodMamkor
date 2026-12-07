"""
Module:   cuisine_filter
Purpose:  The «סגנון מטבח» listing condition (?cuisine= on GET /producers,
          MEH-4368): a business that declared ANY of the asked styles (OR
          within the axis, AND with every other filter). Also
          `apply_declared_filters`, the one call producer_listing makes for the
          filters on what a business declares (kashrut detail + cuisine).
Touches:  producers (read: cuisine_styles).
Does NOT: validate the codes (the route's Literal does, from
          app/cuisine_styles.py) or gate on the business's category: a style
          is the business's own declaration, offered only to prepared-food
          businesses by the dashboard.
Related:  app/services/kashrut_filters.py (the same shape),
          app/services/producer_listing.py (_apply_scalar_filters).
History:  MEH-4368 (creation; its own module because producer_listing.py is
          at the 1,500-line cap, code-execution §16).
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import ColumnElement

from app.models import Producer
from app.services.kashrut_filters import apply_kashrut_detail


def cuisine_condition(codes: Sequence[str] | None) -> ColumnElement[bool] | None:
    """Producers whose cuisine_styles overlap `codes`; None when none asked."""
    if not codes:
        return None
    cond: ColumnElement[bool] = Producer.cuisine_styles.overlap(sorted(set(codes)))
    return cond


def apply_declared_filters(
    q: Any, count_q: Any, filters: dict[str, Any]
) -> tuple[Any, Any]:
    """The filters on what a business declares about itself: kashrut detail
    (?kosher_level, ?kashrut_dairy, verified kashrut only) and ?cuisine.
    Both queries are unchanged when none is asked."""
    q, count_q = apply_kashrut_detail(q, count_q, filters)
    cond = cuisine_condition(filters.get("cuisine"))
    if cond is None:
        return q, count_q
    return q.filter(cond), count_q.filter(cond)
