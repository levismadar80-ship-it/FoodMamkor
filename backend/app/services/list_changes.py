"""
Module:   list_changes
Purpose:  the time filters of GET /producers, kept out of the listing
          module (at its size cap): the cursor's snapshot (`created_before`).
Does NOT: decode the cursor (services/list_cursor.py).
Related:  services/producer_listing.py `_queries`.
History:  MEH-2109 (agent readiness, Sapir 10/12/2026).
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Query

from app.models import Producer


def apply_time_window(
    q: Query[Any], count_q: Query[Any], filters: dict[str, Any]
) -> tuple[Query[Any], Query[Any]]:
    """The listing's time filter: `created_before`, which pins the list to
    the moment a cursor's first page was read."""
    created_before = filters.get("created_before")
    if created_before is not None:
        pinned = Producer.created_at <= created_before
        q, count_q = q.filter(pinned), count_q.filter(pinned)
    return q, count_q
