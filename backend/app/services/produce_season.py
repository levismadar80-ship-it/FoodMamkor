# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-4406 PR body).
"""
Module:   produce_season
Purpose:  «בעונה» for a fruit or vegetable business, worked out from its own
          product list and the Israeli growing calendar, so nobody has to
          mark it by hand.
Touches:  products (read only).
Does NOT: hold the oil and honey seasons, which follow the category alone
          (cert_badges.SEASON_MONTHS), or the editor's mark (in_season_until).
Related:  backend/app/services/cert_badges.py (attach_in_season,
          in_season_now_clause) · frontend/lib/badges.js (in_season_produce).
History:  MEH-4406 (creation).
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.catalog import Product
from app.models.models import Category, Producer

# The categories whose season is read from the products (categories.slug).
PRODUCE_SLUGS = ("veg", "fruit")
# Crops that are vegetables; every other crop below is a fruit. The badge
# carries the category of the crop it found, so it shows that glyph (MEH-4356).
VEG_STEMS = frozenset({"ארטישוק", "אספרגוס", "תירס", "דלעת"})

# MEH-4406: Israeli harvest months, by a stem of the crop's Hebrew name as an
# owner writes it in a product name. Product names only: a stem like «תמר» or
# «משמש» is also a first name or a verb in a description. Apples are left out,
# they are in cold storage and on sale all year.
CROP_MONTHS: tuple[tuple[tuple[str, ...], frozenset[int]], ...] = (
    (("תות",), frozenset({12, 1, 2, 3, 4})),
    (("רימון", "רימונ"), frozenset({9, 10, 11})),
    (("תמר",), frozenset({8, 9, 10})),
    (("תאנ",), frozenset({6, 7, 8, 9})),
    (("ענב",), frozenset({6, 7, 8, 9})),
    (("אפרסמון",), frozenset({10, 11, 12})),
    (("אבוקדו",), frozenset({10, 11, 12, 1, 2, 3})),
    (
        ("הדרים", "תפוז", "קלמנטינ", "מנדרינ", "אשכולי", "פומלה", "פומלית"),
        frozenset({11, 12, 1, 2, 3}),
    ),
    (("מנגו",), frozenset({6, 7, 8, 9})),
    (("ליצ'י", "ליצי"), frozenset({6, 7})),
    (("אבטיח", "מלון"), frozenset({5, 6, 7, 8})),
    (("דובדב", "משמש"), frozenset({5, 6})),
    (("אפרסק", "נקטרינ"), frozenset({5, 6, 7, 8})),
    (("שזיף", "שזיפ"), frozenset({6, 7, 8})),
    (("אגס",), frozenset({8, 9, 10})),
    (("ארטישוק", "אספרגוס"), frozenset({2, 3, 4})),
    (("תירס",), frozenset({6, 7, 8, 9})),
    (("דלעת",), frozenset({9, 10, 11})),
    (("גויאב",), frozenset({9, 10, 11, 12})),
)


def stems_in_season(month: int) -> list[str]:
    """Every crop stem whose harvest month this is."""
    return [s for stems, months in CROP_MONTHS if month in months for s in stems]


def name_in_season(name: str, month: int) -> bool:
    """Whether a product name names a crop in season this month."""
    return any(stem in name for stem in stems_in_season(month))


def _is_produce(p: Any) -> bool:
    slugs = {getattr(c, "slug", None) for c in (getattr(p, "categories", None) or [])}
    return any(s in slugs for s in PRODUCE_SLUGS)


def crop_kind(name: str, month: int) -> str | None:
    """ "veg" or "fruit" for the first in-season crop a product name names, or
    None when it names none."""
    for stem in stems_in_season(month):
        if stem in name:
            return "veg" if stem in VEG_STEMS else "fruit"
    return None


def produce_in_season(
    db: Session, producers: Iterable[Any], month: int
) -> dict[Any, str]:
    """For each fruit or vegetable business on this page with a product in
    season this month, the category of that crop ("fruit" first). One query
    for the whole page."""
    ids = [p.id for p in producers if _is_produce(p)]
    stems = stems_in_season(month)
    if not ids or not stems:
        return {}
    rows = (
        db.query(Product.producer_id, Product.name)
        .filter(
            Product.producer_id.in_(ids),
            Product.is_draft.is_(False),
            or_(*(Product.name.contains(s) for s in stems)),
        )
        .all()
    )
    found: dict[Any, str] = {}
    for producer_id, name in rows:
        kind = crop_kind(str(name), month)
        if kind and found.get(producer_id) != "fruit":
            found[producer_id] = kind
    return found


def produce_in_season_clause(month: int) -> Any:
    """SQL condition: a fruit or vegetable business with a product in season.
    None when no crop is in season this month."""
    stems = stems_in_season(month)
    if not stems:
        return None
    return Producer.categories.any(
        Category.slug.in_(PRODUCE_SLUGS)
    ) & Producer.products.any(or_(*(Product.name.contains(s) for s in stems)))
