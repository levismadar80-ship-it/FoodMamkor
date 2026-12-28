"""
Module:   diet_tags
Purpose:  The one closed list of diet tags a product can carry, and who may
          set each one (MEH-4237 §6). A new tag is one line here, plus its
          Hebrew label in frontend messages; `product_tags.code` has no CHECK,
          so adding a tag needs no migration.
Does NOT: Store anything — the rows live in `product_tags` (models/catalog.py
          ProductTag) and are written by services/product_tags.py.
Related:  app/allergens.py (the same closed-list shape for allergens).
History:  MEH-4237 (creation; part A: registry + provenance, no reads yet).

claim:
  medical   — someone may eat it because of a medical condition (coeliac,
              lactose intolerance, diabetes). Only the business sets it, and
              it is shown «לפי הצהרת בית העסק». The team never does.
  lifestyle — a choice, not a condition (vegan, vegetarian). The team may
              suggest it from the business's own text; the business confirms.
"""

from dataclasses import dataclass
from typing import Literal

Claim = Literal["medical", "lifestyle"]


@dataclass(frozen=True)
class DietTag:
    code: str
    column: str  # the products.is_* column that still carries the tick
    claim: Claim


DIET_TAGS: tuple[DietTag, ...] = (
    DietTag("gluten_free", "is_gluten_free", "medical"),
    DietTag("lactose_free", "is_lactose_free", "medical"),
    DietTag("no_added_sugar", "is_no_added_sugar", "medical"),
    DietTag("vegan", "is_vegan", "lifestyle"),
    DietTag("vegetarian", "is_vegetarian", "lifestyle"),
    # DO NOT add low_carb — MEH-2047 withdrew «דל פחמימות» as a claim;
    # products.is_low_carb stays only until it is dropped.
)

# Who set a tag. owner = the business, on her own form. team = Mehamakor,
# lifestyle tags only. suggested = proposed (AI or team), waiting for her.
# unknown = ticked before this table existed (the backfill).
TAG_SOURCES: tuple[str, ...] = ("owner", "team", "suggested", "unknown")

_BY_COLUMN = {t.column: t for t in DIET_TAGS}


def tag_for_column(column: str) -> DietTag | None:
    return _BY_COLUMN.get(column)
