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
History:  MEH-4406 (creation; the description too, after the live-site check).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.catalog import Product
from app.models.models import Category, Producer

# The categories whose season is read from the products (categories.slug).
PRODUCE_SLUGS = ("veg", "fruit")
# Crops that are vegetables; every other crop below is a fruit. The badge
# carries the category of the crop it found, so it shows that glyph (MEH-4356).
VEG_STEMS = frozenset({"ארטישוק", "אספרגוס", "תירס", "דלעת", "דלעות"})

# MEH-4406: Israeli harvest months, by a stem of the crop's Hebrew name as an
# owner writes it in a product name or the business description. Apples are
# left out, they are in cold storage and on sale all year.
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
    (("דלעת", "דלעות"), frozenset({9, 10, 11})),
    (("גויאב",), frozenset({9, 10, 11, 12})),
)


# Stems that are also ordinary words or names («תמר», «משמש» = serves, «מלון»
# = hotel, «ענבל»): read in product names only, never in the description.
# Measured 14/12 on the live site: of 11 fruit or vegetable businesses, most
# list no products and name their crops only in the description (משתלת אוהד:
# «אבוקדו», «פומלה»; משק פורר: «תותים»), so product names alone missed them.
NAME_ONLY_STEMS = frozenset({"תמר", "משמש", "מלון", "ענב"})


# MEH-4406 review: a stem counts only at the start of a word, after at most
# two Hebrew prefix letters («בתותים», «והרימונים»), so «מתאנול» or a stem in
# the middle of a word does not read as a crop. A few ordinary words start
# with a crop stem; the lookahead after the stem rules each out. One pattern
# serves Python and Postgres (both read (?!…) and [^…]).
_WORD_START = "(^|[^א-ת])[ובהלמשכ]{0,2}"
_NOT_A_CROP = {"תות": "ח", "תמר": "וק", "ענב": "ל", "תאנ": "ול"}


def _stem_re(stem: str) -> str:
    tail = _NOT_A_CROP.get(stem)
    return re.escape(stem) + (f"(?!{tail})" if tail else "")


def season_pattern(stems: Iterable[str]) -> str:
    """A regex that finds any of these crop stems at the start of a word."""
    return _WORD_START + "(" + "|".join(_stem_re(s) for s in stems) + ")"


def _names(stem: str, text: str) -> bool:
    return re.search(season_pattern([stem]), text) is not None


def stems_in_season(month: int) -> list[str]:
    """Every crop stem whose harvest month this is."""
    return [s for stems, months in CROP_MONTHS if month in months for s in stems]


def _description_stems(month: int) -> list[str]:
    return [s for s in stems_in_season(month) if s not in NAME_ONLY_STEMS]


def name_in_season(name: str, month: int) -> bool:
    """Whether a product name names a crop in season this month."""
    return any(_names(stem, name) for stem in stems_in_season(month))


def _is_produce(p: Any) -> bool:
    slugs = {getattr(c, "slug", None) for c in (getattr(p, "categories", None) or [])}
    return any(s in slugs for s in PRODUCE_SLUGS)


def crop_kind(name: str, month: int, *, description: bool = False) -> str | None:
    """ "veg" or "fruit" for the first in-season crop a product name (or, with
    description=True, a business description) names, or None when it names
    none."""
    stems = _description_stems(month) if description else stems_in_season(month)
    for stem in stems:
        if _names(stem, name):
            return "veg" if stem in VEG_STEMS else "fruit"
    return None


def produce_in_season(
    db: Session, producers: Iterable[Any], month: int
) -> dict[Any, str]:
    """For each fruit or vegetable business on this page with a product in
    season this month (by product name, or by its own description), the
    category of that crop ("fruit" first). One query for the products."""
    produce = [p for p in producers if _is_produce(p)]
    ids = [p.id for p in produce]
    stems = stems_in_season(month)
    if not ids or not stems:
        return {}
    rows = (
        db.query(Product.producer_id, Product.name)
        .filter(
            Product.producer_id.in_(ids),
            Product.on_public_page(),
            Product.in_stock.is_(True),
            Product.name.op("~")(season_pattern(stems)),
        )
        .all()
    )
    found: dict[Any, str] = {}

    def _keep(producer_id: Any, kind: str | None) -> None:
        if kind and found.get(producer_id) != "fruit":
            found[producer_id] = kind

    for producer_id, name in rows:
        _keep(producer_id, crop_kind(str(name), month))
    for p in produce:
        text = getattr(p, "description", None)
        if text:
            _keep(p.id, crop_kind(str(text), month, description=True))
    return found


def produce_in_season_clause(month: int) -> Any:
    """SQL condition: a fruit or vegetable business with a product in season.
    None when no crop is in season this month."""
    stems = stems_in_season(month)
    if not stems:
        return None
    in_text = [
        Producer.products.any(
            Product.on_public_page()
            & Product.in_stock.is_(True)
            & Product.name.op("~")(season_pattern(stems))
        )
    ]
    safe = _description_stems(month)
    if safe:
        # coalesce: a NULL description must read as "no crop", not NULL.
        described = func.coalesce(Producer.description, "")
        in_text.append(described.op("~")(season_pattern(safe)))
    return Producer.categories.any(Category.slug.in_(PRODUCE_SLUGS)) & or_(*in_text)
