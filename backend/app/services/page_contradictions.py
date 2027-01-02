# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   page_contradictions
Purpose:  Where a business page says two things that cannot both be true, or
          that a customer reads as such: a starting price above a product that
          is on the page, delivery or pickup promised in the text and not
          marked, «אין משלוחים» in the text while delivery is marked
          (MEH-4467, Sapir 24/12). One check for the owner's «מה ממתין לטיפול»
          and for the apps that build drafts.
Touches:  nothing. Reads the loaded business, its products and locations.
Does NOT: change, block or hide anything, call a model, or compare amounts
          written in a sentence (a fee «מעל 350» may be one step of three).
          The owner's answers to questions are checked against the page by
          faq_page_check.py, with a model.
Related:  services/owner_attention.py · services/mcp_admin_tools.py ·
          services/mcp_admin_writes.py · services/dismissed_hints.py (the check rows)
          · frontend/components/producer/OwnerAttentionCard.jsx.
History:  MEH-4467 (creation).

When in doubt it says nothing: a unit it does not know, a range that covers
the product, a sentence about another shop. A false alarm costs the owner's
trust in the whole card.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, Literal, TypedDict

from app.models.product_orders import WEIGHED_PRICE_UNITS

Kind = Literal["price", "delivery_on", "delivery_off", "pickup"]
QUOTE_MAX = 80


class Contradiction(TypedDict):
    kind: Kind
    # Tied to the words and numbers: «אין כאן טעות» holds until one of them changes.
    key: str
    # price: the starting price as written. The others: the sentence.
    quote: str
    product: str | None  # price only
    price: float | None  # price only


# ------------------------------------------------------------------- price

# «מ-₪52», «מ200», «החל מ-29 ₪», «90», «35-60», «מ-₪99.9 לק״ג». What is left guard-ok: labels as owners write them
# after the first number is the unit.
_LABEL_RE = re.compile(
    r"^(?:החל\s++)?+(?:מ\s*+(?:[-–־]\s*+)?+)?+₪?+\s*+(?P<low>\d[\d,]*+(?:\.\d++)?+)\s*+(?:₪|ש[\"״]ח|שקלים)?+"  # guard-ok: reads what owners wrote
    r"(?:\s*+[-–]\s*+₪?+\s*+\d[\d,]*+(?:\.\d++)?+\s*+(?:₪|ש[\"״]ח)?+)?+(?P<rest>.*)$"  # guard-ok: reads what owners wrote
)
_PER_KG_RE = re.compile(r"^(?:/|ל)\s*(?:[-–]\s*)?(?:ק[\"״']+ג|קג|קילו)\.?$")
_PER_100G_RE = re.compile(r"^(?:/|ל)\s*(?:[-–]\s*)?100\s*(?:גרם|גר['׳]?|ג['׳]?)\.?$")
# An add-on, a bag or a delivery fee kept as a product is not what the
# starting price speaks of.
_ADD_ON_RE = re.compile(
    r"^(?:תוספת|תוספות|דמי|משלוח|שקית\s+נשיאה|אריזת\s+מתנה)(?![א-ת])"
)


def _label(text: str | None) -> tuple[Decimal, frozenset[str] | None] | None:
    """(the lowest amount, the product units it speaks of). None = not a
    price we can read. Units None = no unit written: anything not weighed."""
    found = _LABEL_RE.match((text or "").strip())
    if not found:
        return None
    low = Decimal(found["low"].replace(",", ""))
    rest = found["rest"].strip()
    if not rest:
        return low, None
    if _PER_KG_RE.match(rest):
        return low, frozenset({"kg"})
    if _PER_100G_RE.match(rest):
        return low, frozenset({"100g"})
    return None


def _lowest(product: Any) -> Decimal | None:
    """Sizes replace the product's own price, except a size with none, which
    is sold at it (models/catalog.py ProductVariant)."""
    own = getattr(product, "price_min", None)
    amounts = [
        own if v.price_agorot is None else Decimal(v.price_agorot) / 100
        for v in getattr(product, "variants", None) or []
    ] or [own]
    real = [Decimal(str(a)) for a in amounts if a is not None and a > 0]
    return min(real) if real else None


def _low_price(label: str | None, products: Iterable[Any]) -> Contradiction | None:
    read = _label(label)
    if read is None:
        return None
    low, units = read
    cheaper: list[tuple[Decimal, str]] = []
    for product in products:
        name = str(getattr(product, "name", "") or "").strip()
        if getattr(product, "is_draft", False) or _ADD_ON_RE.match(name):
            continue
        unit = getattr(product, "price_unit", None) or "unit"
        if unit in WEIGHED_PRICE_UNITS if units is None else unit not in units:
            continue
        amount = _lowest(product)
        # Under one shekel is rounding («מ-52» and 51.90).
        if amount is not None and low - amount >= 1:
            cheaper.append((amount, name))
    if not cheaper:
        return None
    amount, name = min(cheaper)
    quote = (label or "").strip()
    return {
        "kind": "price",
        "key": _check_key("price", f"{quote}|{amount.normalize():f}"),
        "quote": quote,
        "product": name,
        "price": float(amount),
    }


# ------------------------------------------------------- delivery and pickup

# Not split at «?»: «יש משלוחים? לא» keeps its answer, and is skipped.
_SENTENCE_RE = re.compile(r"(?<=[.!])\s+|\n+")
# Only a sentence that opens with it and stops there: «בשישי אין משלוחים»,
# «אין משלוחים לאילת» and «מתחת ל-100: אין משלוח» are limits, not a denial.
_NO_DELIVERY_RE = re.compile(
    r"^[\s•\-–]*(?:(?:אנחנו|אצלנו|כרגע|לצערנו)\s+)*"
    r"(?:אין|לא\s+(?:עושים|עושה|מבצעים|מוציאים))\s+"
    r"(?:לנו\s+|כרגע\s+)?משלוח(?:ים)?(?=\s*(?:[.,;!]|$)|\s+(?:רק|אלא)(?![א-ת]))"
)
_ANY_DENIAL_RE = re.compile(r"(?<![א-ת])(?:אין|אינ\w+|בלי|ללא|לא|בוטל\w*)(?![א-ת])")
# A promise says where or how: «משלוחים לכל הארץ», «משלוח עד הבית», «יש משלוחים».
_DELIVERY_RE = re.compile(
    r"(?<![א-ת])(?:(?:יש|עושים|מוציאים)\s+(?:גם\s+)?משלוח(?:ים)?(?![א-ת])"
    r"|ו?משלוח(?:ים)?\s+(?:לכל\s+הארץ|עד\s+(?:הבית|אליכם)|באזור|לאזור|ל?בתים))"
)
_PICKUP_RE = re.compile(r"(?<![א-ת])ו?ה?איסוף\s+(?:ה)?עצמי(?![א-ת])")
# A sentence that may speak of others, of another time or of an exception.
_UNSURE_RE = re.compile(
    r"\?|וולט|תן\s?ביס|משלוחה|wolt|(?<![א-ת])(?:דרך|שם|ברשת|נמכר\w*|שעוש\w+"
    r"|בעבר|פעם|בקרוב|היה|היו|אם|האם|חוץ|למעט|מלבד|פרט)(?![א-ת])",
    re.IGNORECASE,
)
# «איסוף בתיאום» is how a home business keeps its address off the page.
_BY_ARRANGEMENT_RE = re.compile(r"בתיאום|נשלח\s+כתובת")


def _text_saying(texts: Iterable[str | None], pattern: re.Pattern[str]) -> str | None:
    """The first sentence that says it plainly. Any doubt skips it: a false
    alarm costs more than a miss."""
    for text in texts:
        for sentence in _SENTENCE_RE.split(text or ""):
            found = pattern.search(sentence)
            if found is None or _UNSURE_RE.search(sentence):
                continue
            if pattern is not _NO_DELIVERY_RE and _ANY_DENIAL_RE.search(sentence):
                continue
            # «משלוחים לכל הארץ: חנות א, חנות ב» lists the shops that deliver.
            if sentence[found.end() :].lstrip().startswith(":"):
                continue
            if pattern is _PICKUP_RE and _BY_ARRANGEMENT_RE.search(sentence):
                continue
            return sentence.strip(" •-–\t.")
    return None


def _from_text(kind: Kind, sentence: str) -> Contradiction:
    quote = sentence
    if len(quote) > QUOTE_MAX:
        quote = quote[:QUOTE_MAX].rsplit(" ", 1)[0].rstrip(" ,:;-–") + "…"
    return {
        "kind": kind,
        "key": _check_key(kind, sentence),
        "quote": quote,
        "product": None,
        "price": None,
    }


def _check_key(kind: Kind, values: str) -> str:
    digest = hashlib.sha256(values.encode()).hexdigest()[:8]
    return f"attention:check:{kind}:{digest}"


# ------------------------------------------------------------------- facade


def page_contradictions(
    producer: Any,
    *,
    changes: dict[str, Any] | None = None,
    products: Iterable[Any] | None = None,
) -> list[Contradiction]:
    """At most one of each kind. `changes` are fields about to be saved, read
    over the stored ones; `products` replaces the stored list. An organizer
    (ADR-036) sells and delivers nothing, so it has none."""
    changes = changes or {}

    def field(name: str) -> Any:
        return changes[name] if name in changes else getattr(producer, name, None)

    if (getattr(producer, "kind", None) or "producer") == "organizer":
        return []
    rows = getattr(producer, "products", None) if products is None else products
    texts = (field("description"), field("short_description"))
    found: list[Contradiction] = []
    price = _low_price(field("price_range"), rows or [])
    if price:
        found.append(price)
    if field("offers_delivery"):
        denied = _text_saying(texts, _NO_DELIVERY_RE)
        if denied:
            found.append(_from_text("delivery_off", denied))
    elif not field("partner_stores"):  # those shops may be the ones delivering
        promised = _text_saying(texts, _DELIVERY_RE)
        if promised:
            found.append(_from_text("delivery_on", promised))
    # A place of any kind is where one picks up; the text then says how.
    # An address being saved becomes one.
    if not (getattr(producer, "locations", None) or changes.get("address")):
        pickup = _text_saying(texts, _PICKUP_RE)
        if pickup:
            found.append(_from_text("pickup", pickup))
    return found


_ADMIN_TEXT: dict[Kind, str] = {
    "price": 'price_range says "{quote}", but "{product}" costs {price:g} ₪.',  # guard-ok: an admin note
    "delivery_on": 'The text says "{quote}", but offers_delivery is off.',
    "delivery_off": 'The text says "{quote}", but offers_delivery is on.',
    "pickup": 'The text says "{quote}", but the page has no pickup point or place.',
}


def admin_lines(found: Iterable[Contradiction]) -> list[str]:
    """For the apps that build a page, in the admin tools' language."""
    return [_ADMIN_TEXT[c["kind"]].format(**c) for c in found]


def missing_hours(producer: Any) -> list[str]:
    """A place to visit with neither hours nor «בתיאום מראש»: a visitor
    cannot tell when to come. For the page builder only; the owner has it as
    a step on the setup card (frontend/lib/producer-completeness.js)."""
    if (
        (getattr(producer, "kind", None) or "producer") == "organizer"
        or getattr(producer, "has_physical_location", None) is not True
        or getattr(producer, "by_arrangement", None)
    ):
        return []
    hours = [getattr(producer, "opening_hours", None)] + [
        loc.opening_hours
        for loc in getattr(producer, "locations", None) or []
        if loc.is_primary
    ]
    if any((h or "").strip() for h in hours):
        return []
    return [
        "The place has no opening hours and by_arrangement is off."
        " Find which it is, or ask the business; never guess hours."
    ]


def admin_warning(found: Iterable[Contradiction]) -> str | None:
    lines = admin_lines(found)
    if not lines:
        return None
    return (
        "The page contradicts itself: "
        + " ".join(lines)
        + " Check the source and fix it, or ask the admin."
    )


def product_warning(
    producer: Any, values: dict[str, Any], product: Any = None
) -> str | None:
    """The warning for a product about to be added, or changed when `product`
    is given: only the price check depends on it."""
    saved = SimpleNamespace(
        name=getattr(product, "name", None),
        price_min=getattr(product, "price_min", None),
        price_unit=getattr(product, "price_unit", None),
        variants=getattr(product, "variants", None),
    )
    for name in ("name", "price_min", "price_unit"):
        if name in values:
            setattr(saved, name, values[name])
    others = [p for p in producer.products or [] if p is not product]
    found = page_contradictions(producer, products=[*others, saved])
    return admin_warning(c for c in found if c["kind"] == "price")
