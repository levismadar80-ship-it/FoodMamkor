"""MEH-4459: the categories with the most live businesses, by name.

The site chat introduced Mehamakor with a fixed list («בשר במרעה, לחם
מחמצת, גבינות, ירקות אורגניים») that no longer matched the catalog (one meat
business, no "organic" category). The list now follows the catalog, the same
rule the meta descriptions use on the frontend: the top categories by
live-business count, ties broken by slug so the text is stable.

Cached in-process for an hour, per worker: the chat's system prompt is
prompt-cached by Anthropic, so it should change rarely. After the ranking
changes, workers can disagree for up to an hour; for display text that is
fine. Keyed "he" because Category.name is Hebrew and so is the chat prompt.
"""

from __future__ import annotations

import time

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Category, Producer, ProducerCategory
from app.services.producer_listing import is_business

TOP_CATEGORY_COUNT = 4
_TTL_SECONDS = 3600
_cache: dict[str, tuple[float, str]] = {}


def rank_category_names(
    rows: list[tuple[str, str, int]], n: int = TOP_CATEGORY_COUNT
) -> list[str]:
    """Pure: ``(slug, name, count)`` rows → the ``n`` names with the most
    businesses, ties by slug. Rows with no business are dropped."""
    live = [r for r in rows if r[2] > 0 and r[1]]
    live.sort(key=lambda r: (-r[2], r[0]))
    return [name for _, name, _ in live[:n]]


def top_category_names(db: Session, n: int = TOP_CATEGORY_COUNT) -> str:
    """«עוגות וקינוחים, פירות, ירקות, שמנים», or "" when nothing is live."""
    hit = _cache.get("he")
    now = time.monotonic()
    if hit and now - hit[0] < _TTL_SECONDS:
        return hit[1]
    rows = (
        db.query(Category.slug, Category.name, func.count(func.distinct(Producer.id)))
        .join(ProducerCategory, ProducerCategory.category_id == Category.id)
        .join(Producer, Producer.id == ProducerCategory.producer_id)
        .filter(is_business())
        .group_by(Category.slug, Category.name)
        .all()
    )
    text = ", ".join(rank_category_names([(s, nm, c) for s, nm, c in rows], n))
    _cache["he"] = (now, text)
    return text


def clear_cache() -> None:
    """For tests."""
    _cache.clear()
