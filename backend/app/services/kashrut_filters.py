"""
Module:   kashrut_filters
Purpose:  The «מהדרין ומעלה» and «חלבי · בשרי · פרווה» listing conditions
          (?kosher_level, ?kashrut_dairy on GET /producers).
Touches:  producers (read: kashrut_badges, kashrut_dairy, kashrut dates).
Does NOT: decide what verified kashrut is: that stays
          producer_listing._kosher_condition (MEH-986, MEH-1260), which both
          conditions here carry.
Related:  app/services/producer_listing.py (_apply_scalar_filters),
          app/services/trust_tier.py (MEHADRIN_AND_ABOVE).
History:  MEH-4372 (creation; its own module because producer_listing.py
          is at the 1,500-line cap, code-execution §16).
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import ColumnElement, and_, or_

from app.kashrut_supervisors import STRICT_SUPERVISOR_CODES
from app.models import Producer
from app.services.kashrut_supervision import supervisor_condition
from app.services.trust_tier import MEHADRIN_AND_ABOVE


def kashrut_detail_condition(
    kosher_level: str | None, kashrut_dairy: str | None
) -> ColumnElement[bool] | None:
    """MEH-4367: «מהדרין ומעלה» and «חלבי · בשרי · פרווה». Both narrow
    VERIFIED kashrut only — each carries _kosher_condition(True), so an
    unverified or expired business never matches, whatever it declares.
    The level reads only what an admin approved, never text.
    """
    if kosher_level is None and kashrut_dairy is None:
        return None
    from app.services.producer_listing import _kosher_condition

    conds = [_kosher_condition(True)]
    if kosher_level is not None:
        # MEH-4467: or a named badatz («מי משגיח») beside the checked kashrut.
        badge = Producer.kashrut_badges.overlap(sorted(MEHADRIN_AND_ABOVE))
        named = supervisor_condition(STRICT_SUPERVISOR_CODES)
        conds.append(badge if named is None else or_(badge, named))
    if kashrut_dairy is not None:
        conds.append(Producer.kashrut_dairy == kashrut_dairy)
    return and_(*conds)


def apply_kashrut_detail(
    q: Any, count_q: Any, filters: dict[str, Any]
) -> tuple[Any, Any]:
    """Narrow the listing query and its count query by kashrut_detail_condition
    (?kosher_level, ?kashrut_dairy); both unchanged when neither is asked."""
    cond = kashrut_detail_condition(
        filters.get("kosher_level"), filters.get("kashrut_dairy")
    )
    if cond is None:
        return q, count_q
    return q.filter(cond), count_q.filter(cond)
