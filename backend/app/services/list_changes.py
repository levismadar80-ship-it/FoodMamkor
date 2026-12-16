"""
Module:   list_changes
Purpose:  the time filters of GET /producers, kept out of the listing
          module (at its size cap): the cursor's snapshot (`created_before`)
          and "changed since" (`updated_since`), so an agent that keeps its
          own copy of the catalog asks only for what moved.
Does NOT: decode the cursor (services/list_cursor.py).
          Does NOT see a change saved only on a child row (a product, a
          branch), or a business that left the list, so a syncing client
          still re-reads the whole list now and then. A save nobody sees (the
          nightly risk score) does count as a change. The sitemap's <lastmod>
          reads the same column, but only for edited rows; this filter also
          falls back to created_at for a business never edited.
Related:  services/producer_listing.py `_queries` · models/models.py
          Producer.updated_at (NULL until the first edit) and created_at
          (naive UTC).
History:  MEH-2109 (agent readiness, Sapir 10/12/2026).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import ColumnElement, and_, or_
from sqlalchemy.orm import Query

from app.models import Producer


def as_utc(moment: datetime) -> datetime:
    """A time with no zone is read as UTC."""
    if moment.tzinfo is None:
        return moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc)


def changed_since(moment: datetime) -> ColumnElement[bool]:
    """Edited at or after `moment`, or never edited and created at or after it.

    `updated_at` is tz-aware and `created_at` naive UTC, so each side is
    compared with its own kind instead of COALESCE-ing the two types.
    """
    aware = as_utc(moment)
    naive = aware.replace(tzinfo=None)
    return or_(
        Producer.updated_at >= aware,
        and_(Producer.updated_at.is_(None), Producer.created_at >= naive),
    )


def apply_time_window(
    q: Query[Any], count_q: Query[Any], filters: dict[str, Any]
) -> tuple[Query[Any], Query[Any]]:
    """The listing's time filters: `created_before` (a cursor pins the list
    to the moment its first page was read) and `updated_since`."""
    created_before = filters.get("created_before")
    if created_before is not None:
        pinned = Producer.created_at <= created_before
        q, count_q = q.filter(pinned), count_q.filter(pinned)
    updated_since = filters.get("updated_since")
    if updated_since is not None:
        changed = changed_since(updated_since)
        q, count_q = q.filter(changed), count_q.filter(changed)
    return q, count_q
