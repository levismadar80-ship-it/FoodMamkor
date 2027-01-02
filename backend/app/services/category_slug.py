"""
Module:   category_slug
Purpose:  Produce the stable ASCII identity for a category row, server-side, so
          `categories.slug` can be NOT NULL without any writer having to
          remember it.
Touches:  DB — reads `categories` only when resolving a collision
          (`resolve_unique_slug`); the pure `slug_for_name` touches nothing.
Does NOT: rename or re-derive a slug when a category is renamed. Surviving a
          rename is the entire point of the column — see the DO NOT below.
          Does NOT own the one-time backfill; that is revision a7c3e91d5f28,
          which carries its own copy of the fixed table for exactly the reason
          Alembic revisions never import app code (they must keep running after
          the app moves on).
Related:  backend/alembic/versions/20260821_0900_a7c3e91d5f28_meh2139_add_category_slug.py
          frontend/components/CategorySelector.jsx (the consumer)
History:  MEH-2139 chunk 2 (creation).
"""

from typing import TYPE_CHECKING, cast
from app.utils.hebrew_slug import SLUG_MAX, slug_for_name

# MEH-2139: the `Session` import is TYPE_CHECKING-only, and that is load-bearing
# rather than stylistic. This module imports `hashlib` and `re` and nothing else,
# which is what lets `test_sha1_fallback_is_stable_ACROSS_PROCESSES` load it BY
# PATH in two fresh interpreters instead of importing the `app` package. A
# runtime `from sqlalchemy.orm import Session` here would pull SQLAlchemy into
# both children again — measured to cost ~46s and to push the p95 assertion in
# `TestLoginTimingEqualization` into a rerun. Annotations are strings under
# `from __future__`-less Python only when quoted, so they are quoted below.
if TYPE_CHECKING:  # pragma: no cover - typing only, never imported at runtime
    from collections.abc import Iterable

    from sqlalchemy.orm import Session


# MEH-3531: every category the site knows, slug -> department group (the 6
# groups of the /map and /producers chip row). The ONE list: the frontend's
# lib/category-taxonomy.js is generated from here (scripts/shared_constants.py),
# so a new category is one line here plus its glyph and its two names, and
# __tests__/CategoryTaxonomyGuard.test.js names what is missing.
# Order = NAME_TO_SLUG, then the rows created from the admin, under the English
# slugs revision b3d5f7a9c1e2 gave them. tests/test_category_slug.py holds both.
CATEGORY_GROUPS = {
    "meat": "meat",
    "dairy": "dairy",
    "eggs": "dairy",
    "bread": "bread",
    "oil": "pantry",
    "veg": "produce",
    "fruit": "produce",
    "ferments": "pantry",
    "prepared": "pantry",
    "herbs": "care",
    "care": "care",
    "cosmetics": "care",
    "candles": "care",
    "drinks": "pantry",
    "spices": "pantry",
    "chocolate": "pantry",
    "honey": "pantry",
    "fish": "meat",
    "coffee": "pantry",
    # MEH-3738: cooked to order (platters, salads, small catering).
    "cooked-to-order": "pantry",
    # MEH-3911: cakes, cookies, tarts, desserts. Baked goods: the bread group.
    "cakes-desserts": "bread",
}


def resolve_unique_slug(db: "Session", name: str) -> str:
    """`slug_for_name` plus a numeric suffix until the DB accepts it.

    The UNIQUE constraint is the real authority — this only avoids handing it a
    duplicate it would have to reject with a 500. Imported lazily so this module
    stays importable without the ORM (the pure half is unit-tested on its own).
    """
    from app.models.models import Category

    base = slug_for_name(name)
    candidate = base
    n = 2
    while db.query(Category.id).filter(Category.slug == candidate).first():
        suffix = f"-{n}"
        candidate = f"{base[: SLUG_MAX - len(suffix)]}{suffix}"
        n += 1
    return candidate


# DO NOT re-derive the slug when a category is renamed, here or anywhere else.
#        Surviving a rename is the whole reason the column exists — a slug that
#        follows the display name is the original bug with extra steps.


def bulk_slugs(db: "Session", names: "Iterable[str]") -> dict[str, str]:
    """Slugs for a batch of names, each unique against the DB **and each other**.

    The seeder inserts 18 rows in ONE statement, so per-row `resolve_unique_slug`
    would not see its own siblings and could hand out the same slug twice inside a
    single insert. This reads the taken set once and reserves as it goes.

    Why it is needed at all — the case is real, not hypothetical, and there is a
    test for it (`test_seed_never_updates_a_row_and_reinserts_the_freed_name`):
    renaming a seeded category FREES its canonical name while the row KEEPS its
    slug (surviving a rename is the point). The next seed then re-inserts the
    freed name, and that new row cannot also be `dairy`. It gets `dairy-2`, the
    documented insert-only contract is preserved, and the original row stays the
    one the popular grid matches — which is correct: it IS the dairy category,
    whatever the admin renamed it to.
    """
    from app.models.models import Category

    rows = cast("list[tuple[str | None]]", db.query(Category.slug).all())
    taken = {row[0] for row in rows if row[0]}
    out: dict[str, str] = {}
    for name in names:
        base = slug_for_name(name)
        candidate = base
        n = 2
        while candidate in taken:
            suffix = f"-{n}"
            candidate = f"{base[: SLUG_MAX - len(suffix)]}{suffix}"
            n += 1
        taken.add(candidate)
        out[name] = candidate
    return out
