# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   listed_town
Purpose:  Answer «which town did she mean?» for a town a buyer typed: its one
          stored spelling, or None when no list knows it.
Touches:  reads `cities` (name_he), after the static list and the bundled
          locality file, which need no query.
Does NOT: compare two towns (app/data/cities.py town_key), or know which
          towns a business delivers to (product_order_delivery.py).
Related:  routers/cities.py (the pick list the buyer sees).
History:  Refs MEH-4467 (creation: an order to a town spelled another way was
          refused, or passed as a town the business had excluded).
"""

from __future__ import annotations

from functools import lru_cache

from sqlalchemy.orm import Session

from app.data.cities import CITY_ALIASES, ISRAEL_CITIES, canonical_city, town_key
from app.models.models import City
from app.services.city_centroid import bundled_town_names


@lru_cache(maxsize=1)
def _towns_by_key() -> dict[str, str]:
    """town_key → the spelling the site stores, for every bundled town."""
    names = (*ISRAEL_CITIES, *CITY_ALIASES.values(), *bundled_town_names())
    towns: dict[str, str] = {}
    for name in names:
        towns.setdefault(town_key(name), canonical_city(name) or name)
    return towns


def listed_town(db: Session, typed: str | None) -> str | None:
    key = town_key(typed)
    if not key:
        return None
    listed = _towns_by_key().get(key)
    if listed:
        return listed
    # The official table holds a few places the bundled file could not locate.
    for (name,) in db.query(City.name_he):
        if town_key(name) == key:
            return canonical_city(name)
    return None
