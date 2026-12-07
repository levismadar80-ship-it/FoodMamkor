"""
Module:   listing_extra_filters
Purpose:  Two narrowing filters of GET /producers that live outside
          producer_listing.py: ?allergen_free (MEH-4360, «התאמה אישית») and
          the semantic fallback's `ids` (MEH-4369).
Touches:  producers (read), products (read, via allergen_free_condition).
Does NOT: rank or score anything; both only narrow the query and its count
          query by the same condition.
Related:  app/services/producer_listing.py (build_producers_query),
          app/services/natural_search.py (allergen_free_condition),
          app/services/semantic_search.py (where `ids` come from).
History:  merge train 8 (06-07/12): moved out of producer_listing.py, which
          is at the 1,500-line cap (code-execution §16) and whose
          build_producers_query passed the C901 complexity limit once both
          branches were in it.
"""

from __future__ import annotations

from typing import Any

from app.models import Producer


def apply_extra_filters(
    q: Any, count_q: Any, filters: dict[str, Any]
) -> tuple[Any, Any]:
    """Narrow the listing query and its count query by ?allergen_free and
    `ids`; both unchanged when neither is given."""
    conds = []
    if filters.get("allergen_free"):  # MEH-4360: one product free of each
        from app.services.natural_search import allergen_free_condition

        conds.append(allergen_free_condition(filters["allergen_free"]))
    if (ids := filters.get("ids")) is not None:  # MEH-4369 semantic fallback
        conds.append(Producer.id.in_(ids))
    for cond in conds:
        q, count_q = q.filter(cond), count_q.filter(cond)
    return q, count_q
