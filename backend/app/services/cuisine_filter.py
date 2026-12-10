"""
Module:   cuisine_filter
Purpose:  The «סגנון מטבח» listing condition (?cuisine= on GET /producers,
          MEH-4368): a business that declared ANY of the asked styles (OR
          within the axis, AND with every other filter). Also
          `apply_declared_filters`, the one call producer_listing makes for the
          filters on what a business declares (kashrut detail + cuisine), and
          `clear_styles_without_prepared`: the owner's category save drops
          the styles with «מוצרים מוכנים» (chunk B).
Touches:  producers (read: cuisine_styles; write: cleared with the category).
Does NOT: validate the codes (the route's Literal does, from
          app/cuisine_styles.py) or refuse a style write from another
          category: the dashboard offers the picker to prepared-food
          businesses only, and a later category save without it clears them.
Related:  app/services/kashrut_filters.py (the same shape),
          app/services/producer_listing.py (_apply_scalar_filters).
History:  MEH-4368 (creation; its own module because producer_listing.py is
          at the 1,500-line cap, code-execution §16).
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import ColumnElement

from sqlalchemy.orm import Session

from app.models import Producer
from app.models.models import Category
from app.services.kashrut_filters import apply_kashrut_detail
from app.services.open_saturday import apply_open_saturday
from app.services.kashrut_status import apply_no_kashrut_certificate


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
    (?kosher_level, ?kashrut_dairy, verified kashrut only), ?open_saturday
    (its hours, MEH-4475) and ?cuisine. Both queries are unchanged when none
    is asked."""
    q, count_q = apply_kashrut_detail(q, count_q, filters)
    q, count_q = apply_open_saturday(q, count_q, filters)
    q, count_q = apply_no_kashrut_certificate(q, count_q, filters)  # MEH-4476
    cond = cuisine_condition(filters.get("cuisine"))
    if cond is None:
        return q, count_q
    return q.filter(cond), count_q.filter(cond)


# The category a cooking style describes (lib/category-taxonomy.js «מוצרים מוכנים»).
CUISINE_CATEGORY_SLUG = "prepared"


def clear_styles_without_prepared(
    db: Session, producer: Producer, category_ids: Sequence[int]
) -> None:
    """MEH-4368: a business whose new categories leave out «מוצרים מוכנים»
    loses its cuisine styles, so it stops matching ?cuisine= and counting
    toward the chip gate while the dashboard no longer shows the picker."""
    if not producer.cuisine_styles:
        return
    kept = (
        db.query(Category.id)
        .filter(
            Category.id.in_(list(category_ids)), Category.slug == CUISINE_CATEGORY_SLUG
        )
        .first()
    )
    if kept is None:
        producer.cuisine_styles = []  # type: ignore[assignment]
