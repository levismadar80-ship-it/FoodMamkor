# guard-ok: not yet in [tool.mypy].files: backend/pyproject.toml is edit-denied for agent sessions (MEH-442); `mypy --strict` passes on this file (30/12/2026). Add the line, then drop this one.
"""
Module:   free_from_claim
Purpose:  Does a business's own text SAY it is free of something? «ללא גלוטן»
          written together in one field is such a claim; «ללא חומרים משמרים»
          in one place and «בוטנים» in another is not.
Touches:  Nothing by itself, returns SQLAlchemy conditions; callers run them.
Does NOT: read the owner's marks (producer_listing.product_diet_condition,
          natural_search.allergen_free_product) or the typed query
          (natural_search.parse_query).
Related:  app/services/natural_search.py (_group_condition),
          app/services/product_search.py (_product_tag_filter).
History:  MEH-4467 (30/12/2026: on production «בלי בוטנים» found two shops that
          sell peanuts, and «בלי ביצים» two egg farms, because each word was
          matched alone).

What counts, in one field: a negation («ללא», «בלי», «נטול…») right before the
word, or «gluten free» in English. What does not, always on the safe side:

* a claim after a denial in the same clause: «אין לנו מוצרים ללא גלוטן»,
  «המטבח אינו נטול גלוטן»;
* the word alone or a warning: «לא מתאים לחולי צליאק», «מכיל בוטנים»;
* a longer word («ללא חלבון» is not «ללא חלב»), or one kind of it only
  («ללא חלב פרה» may be goat milk);
* the second item of a list («ללא סוכר וביצים»): it can also be read as «no
  sugar, and eggs». The owner's mark still finds such a business.

# DO NOT go back to matching the words one by one: for someone with an allergy
# a wrong result is worse than a missing one.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Any

from sqlalchemy import ColumnElement, func, or_

from app.models import Category, Producer, Product

NEGATIONS = ("ללא", "בלי", "נטול", "נטולת", "נטולי", "נטולות")

_START = r"(^|[^א-ת])"
_END = r"($|[^א-ת])"
_GAP = r"[\s־–-]+"
# «פרה» / «בקר» after the word: only one kind of milk is missing.
_ONE_KIND = r"(?!\s+(פרה|בקר)($|[^א-ת]))"
_DENIAL = r"(אין|לא|אינ[א-ת]*)"
# Up to three words between the denial and the claim; punctuation ends it.
_UP_TO_THREE_WORDS = r"(\s+[א-ת\"'׳״]+){0,3}\s+"


def _claim_pattern(words: Sequence[str], english: Sequence[str]) -> str:
    named = "|".join(_GAP.join(re.escape(p) for p in w.split()) for w in words)
    claim = rf"[והש]?({'|'.join(NEGATIONS)}){_GAP}({named}){_ONE_KIND}"
    in_english = "|".join(rf"{re.escape(w)}[\s-]*free" for w in english)
    return f"({claim}|{in_english})" if in_english else f"({claim})"


def says_free_of(
    columns: Sequence[Any], words: Sequence[str], english: Sequence[str] = ()
) -> ColumnElement[bool]:
    """One of `columns` claims to be free of one of `words` (any spelling)."""
    claim = _claim_pattern(words, english)
    denied = f"{_START}{_DENIAL}{_UP_TO_THREE_WORDS}{claim}{_END}"
    return or_(
        *[
            func.regexp_replace(column, denied, " ", "gi").op("~*")(
                f"{_START}{claim}{_END}"
            )
            for column in columns
        ]
    )


def business_says_free_of(
    words: Sequence[str], english: Sequence[str] = ()
) -> ColumnElement[bool]:
    """The business's name, texts, a category or a public product claims it."""
    return or_(
        says_free_of(
            [Producer.name, Producer.description, Producer.short_description],
            words,
            english,
        ),
        Producer.categories.any(says_free_of([Category.name], words, english)),
        Producer.products.any(
            Product.on_public_page()
            & says_free_of([Product.name, Product.description], words, english)
        ),
    )
