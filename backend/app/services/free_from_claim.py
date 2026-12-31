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
  «המטבח אינו נטול גלוטן», «not peanut-free»;
* a question: «ללא גלוטן?», «peanut-free?»;
* a claim beside its opposite, in the same product or in the business's own
  texts: «ללא בוטנים. עלול להכיל בוטנים», «may contain peanuts»;
* the text of a product whose owner declared «מכיל» or «עלול להכיל» it;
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
from typing import Any, NamedTuple

from sqlalchemy import ColumnElement, and_, any_, func, literal, not_, or_, true

from app.models import Category, Producer, Product

NEGATIONS = ("ללא", "בלי", "נטול", "נטולת", "נטולי", "נטולות")


class FreeOf(NamedTuple):
    """What a text must say it is free of."""

    words: tuple[str, ...]  # any of these spellings
    english: tuple[str, ...] = ()  # «<word> free»
    allergen: str | None = None  # its code in app/allergens.py
    # False for sugar: «ללא תוספת סוכר, מכיל סוכרים באופן טבעי» is one honest label.
    contradicted: bool = True


_LETTER = "א-תa-z"
_START = rf"(^|[^{_LETTER}])"
_END = rf"($|[^{_LETTER}])"
_GAP = r"[\s־–-]+"
# «פרה» / «בקר» after the word: only one kind of milk is missing.
_ONE_KIND = r"(?!\s+(פרה|בקר)($|[^א-ת]))"
_NOT_ASKED = r"(?![^.!?,;\n]*\?)"
_DENIAL = r"(אין|לא|אינ[א-ת]*)"
_DENIAL_ENGLISH = r"(not?|non|never|cannot|without|[a-z]+n['’]t)"
# Up to three words between the denial and the claim; punctuation ends it.
_UP_TO_THREE_WORDS = r"(\s+[א-ת\"'׳״]+){0,3}\s+"
_UP_TO_THREE_ENGLISH = r"(\s+[a-z'’-]+){0,3}[\s-]+"
_CONTAINS = r"(מכיל(ה|ים|ות)?|contain(s|ing)?)"
_CONTAINS_NOT = rf"{_START}[וש]?((לא|אינ[א-ת]*|not|[a-z]+n['’]t)\s+{_CONTAINS}|contains?\s+no{_END})"
_WARNING = rf"{_START}[והש]?({_CONTAINS}|להכיל|עקבות|traces)"


def _named(free_of: FreeOf) -> str:
    return "|".join(_GAP.join(re.escape(p) for p in w.split()) for w in free_of.words)


def _claim_pattern(free_of: FreeOf) -> str:
    claim = rf"[והש]?({'|'.join(NEGATIONS)}){_GAP}({_named(free_of)}){_ONE_KIND}"
    in_english = "|".join(rf"{re.escape(w)}[\s-]*free" for w in free_of.english)
    return f"({claim}|{in_english})" if in_english else f"({claim})"


def _claims(column: Any, free_of: FreeOf) -> ColumnElement[bool]:
    claim = _claim_pattern(free_of)
    denied = (
        f"{_START}({_DENIAL}{_UP_TO_THREE_WORDS}"
        f"|{_DENIAL_ENGLISH}{_UP_TO_THREE_ENGLISH}){claim}{_END}"
    )
    return func.regexp_replace(column, denied, " ", "gi").op("~*")(
        f"{_START}{claim}{_NOT_ASKED}{_END}"
    )


def _warns(column: Any, free_of: FreeOf) -> ColumnElement[bool]:
    """«מכיל: חלב, בוטנים», read after «לא מכיל» and the claims are taken out."""
    text: ColumnElement[str] = func.coalesce(column, "")
    for harmless in (_claim_pattern(free_of), _CONTAINS_NOT):
        text = func.regexp_replace(text, harmless, ".", "gi")
    names = "|".join([_named(free_of), *(f"{re.escape(w)}s?" for w in free_of.english)])
    return text.op("~*")(
        rf"{_WARNING}[^.!?;\n]{{0,80}}[^{_LETTER}][והב]?({names}){_END}"
    )


def says_free_of(columns: Sequence[Any], free_of: FreeOf) -> ColumnElement[bool]:
    """One of `columns` claims to be free of it, and none says it is there."""
    claimed = or_(*[_claims(c, free_of) for c in columns])
    if not free_of.contradicted:
        return claimed
    return and_(claimed, not_(or_(*[_warns(c, free_of) for c in columns])))


def not_declared(code: str) -> ColumnElement[bool]:
    """The owner did not declare «מכיל» or «עלול להכיל» `code` on the product.
    `= ANY(NULL)` is NULL, hence the explicit IS NULL branches."""
    return and_(
        or_(Product.allergens.is_(None), ~(literal(code) == any_(Product.allergens))),
        or_(
            Product.may_contain.is_(None), ~(literal(code) == any_(Product.may_contain))
        ),
    )


def product_says_free_of(free_of: FreeOf) -> ColumnElement[bool]:
    """A public product's own text claims it; the owner's «מכיל» wins over it."""
    text = and_(
        Product.on_public_page(),
        says_free_of([Product.name, Product.description], free_of),
    )
    return and_(text, not_declared(free_of.allergen)) if free_of.allergen else text


def product_agrees(free_of: FreeOf) -> ColumnElement[bool]:
    """A product that what the business says of itself may cover:
    neither the owner's «מכיל» nor its own text says it is there."""
    agrees: list[ColumnElement[bool]] = [true()]
    if free_of.allergen:
        agrees.append(not_declared(free_of.allergen))
    if free_of.contradicted:
        texts = (Product.name, Product.description)
        agrees.append(not_(or_(*[_warns(c, free_of) for c in texts])))
    return and_(*agrees)


def business_says_free_of(free_of: FreeOf) -> ColumnElement[bool]:
    """The business's name, texts or a category claims it, not one product."""
    return or_(
        says_free_of(
            [Producer.name, Producer.description, Producer.short_description], free_of
        ),
        Producer.categories.any(says_free_of([Category.name], free_of)),
    )
