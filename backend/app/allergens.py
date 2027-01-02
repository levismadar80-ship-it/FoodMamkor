"""Product allergen codes (MEH-2662).

The closed list a business picks from on a product: the 14 major allergens of
the EU / Israeli food-labelling lists, plus fava beans (פול) — Israeli labels
must say «מכיל פול» because of G6PD deficiency (MEH-3439). Codes are English (code/DB/routes stay
English); the Hebrew labels live in frontend messages. Self-declared by the
business — shown on the product sheet as «לפי הצהרת בית העסק», never verified.
"""

from collections.abc import Iterable
from typing import Any

ALLERGEN_CODES: tuple[str, ...] = (
    "gluten",
    "milk",
    "eggs",
    "tree_nuts",
    "peanuts",
    "sesame",
    "soy",
    "fish",
    "crustaceans",
    "molluscs",
    "celery",
    "mustard",
    "sulphites",
    "lupin",
    "fava_beans",  # MEH-3439: Israel-specific, G6PD
)

_ALLOWED = frozenset(ALLERGEN_CODES)

# What a product marked vegetarian or vegan cannot say it contains.
NOT_VEGETARIAN_ALLERGENS: tuple[str, ...] = ("fish", "crustaceans", "molluscs")
NOT_VEGAN_ALLERGENS: tuple[str, ...] = ("milk", "eggs", *NOT_VEGETARIAN_ALLERGENS)

# MEH-4821: one list for the business and for the visitor (the «סינון» panel and
# «התאמה אישית»), in one order. Gluten is a diet mark of its own («ללא גלוטן»).
FILTER_ALLERGENS: tuple[str, ...] = tuple(c for c in ALLERGEN_CODES if c != "gluten")
# The ones a visitor sees at once; the rest open with «עוד אלרגיות».
COMMON_ALLERGENS: tuple[str, ...] = FILTER_ALLERGENS[
    : FILTER_ALLERGENS.index("crustaceans")
]


def normalize_allergens(value: Iterable[str] | None) -> list[str] | None:
    """None stays None, and so does an empty list: NULL means "the owner
    filled nothing", and storing [] could later be read as "contains no
    allergens", which is a food-safety claim nobody made. A non-empty list is
    de-duplicated and returned in canonical order; an unknown code raises
    ValueError (→ 422), so a typo can never be stored as a claim about the
    food."""
    if not value:
        return None
    unknown = [c for c in value if c not in _ALLOWED]
    if unknown:
        raise ValueError(
            f"unknown allergen code(s): {', '.join(sorted(set(map(str, unknown))))}"
        )
    present = set(value)
    return [c for c in ALLERGEN_CODES if c in present]


def drop_contained(
    allergens: list[str] | None, may_contain: list[str] | None
) -> list[str] | None:
    """MEH-3439: remove from «עלול להכיל» every code already in «מכיל» — the
    product cannot both contain an allergen and only maybe contain it. An
    empty result is None, for the same reason as normalize_allergens."""
    if not may_contain:
        return None
    contained = set(allergens or ())
    rest = [c for c in may_contain if c not in contained]
    return rest or None


# MEH-3442: the two codes whose source must be named on a label (EU 1169/2011
# Annex II: which cereal, which nut), and the product column that names it.
DETAIL_COLUMNS: dict[str, str] = {"gluten": "gluten_detail", "tree_nuts": "nuts_detail"}


def detail_if_declared(
    code: str,
    allergens: list[str] | None,
    may_contain: list[str] | None,
    detail: str | None,
) -> str | None:
    """MEH-3442: keep «איזה דגן?» / «איזה אגוז?» only while its code is ticked
    in «מכיל» or «עלול להכיל» — a detail for an allergen that is no longer
    declared would never be shown and must not come back if it is ticked
    again later."""
    if code in (allergens or ()) or code in (may_contain or ()):
        return detail
    return None


DECLARATION_FIELDS: tuple[str, ...] = (
    "allergens",
    "may_contain",
    "gluten_detail",
    "nuts_detail",
    "no_allergens",
)


def declaration_of(product: Any) -> dict[str, Any]:
    """MEH-4821: everything the business declared about a product's allergens.
    Whoever shows a product's allergens takes all of it: «מכיל» without «עלול
    להכיל» reads as a full answer. None = nothing declared."""
    if product is None:
        return dict.fromkeys(DECLARATION_FIELDS) | {"no_allergens": False}
    return {field: getattr(product, field) for field in DECLARATION_FIELDS}
