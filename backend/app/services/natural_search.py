"""
Module:   natural_search
Purpose:  Read a typed search the way a person means it: «משלוח שמן זית אשדוד»
          is a product (שמן זית), a place (אשדוד) and a way to receive it
          (משלוח) — not four words that must all appear in a business's text.
          Builds the SQL condition for that reading, and the shorter queries
          to fall back to when the full one finds nothing.
Touches:  Nothing by itself — returns SQLAlchemy conditions; callers run them.
Does NOT: tokenise or build ILIKE variants (app/utils/hebrew_search.py), own
          the per-token match (producer_listing._token_search_filter) or the
          city / delivery / pickup filters (listing_delivery_filters._near_city_condition,
          _has_delivery_condition, _pickup_condition). It composes them.
Related:  app/services/producer_listing.py:1255 (_apply_search_filter),
          app/routers/search.py:115 (smart_search), app/data/cities.py:223.
History:  MEH-1665 (spelling correction step in fallback_queries);
          MEH-4095 (creation — 39 of 107 real queries returned nothing on
          1/12/2026; Sapir's screenshot «משלוח שמן זית אשדוד»).
          MEH-4342 (diet and allergen-free phrases).
          MEH-4467 (30/12/2026: «בלי בוטנים» found shops that sell peanuts; the
          text side now needs the claim written together, free_from_claim.py).

How a query is read
-------------------
The tokens are split into groups, and the groups are AND-ed:

* a CITY span («אשדוד», «בתל אביב», «תל-אביב», «ת"א»): located in the city OR
  delivers to it (nationwide included) — the map's own city filter. The
  words' plain text match is OR-ed in, so a city word can only ever ADD rows
  compared to the old reading, never lose one («כרמל» the neighbourhood is
  still «כרמל» the word).
* a DELIVERY phrase («משלוח», «משלוחים», «עד הבית», «לכל הארץ»): delivers at
  all (the «משלוחים» chip), OR the words' text.
* a PICKUP phrase («איסוף עצמי»): has a pickup point (in the city, when one
  was named), OR the words' text.
* a REGION word («נגב», «בגליל», «השרון», «מרכז»): any of the region's
  cities, read the same way as a city (app/data/regions.py), OR the text.
* an ENGLISH word on a short list («honey», «olive oil»): its Hebrew reading
  OR the English text as typed.
* an ENGLISH PLACE («Haifa», «Petach Tikva», «the Galilee»): read as the
  Hebrew city or region above. A small locality that is not on the site's city
  list is read as its Hebrew words, OR the English text. MEH-3637.
* a DIET phrase («טבעוני», «צמחונית», «ללא גלוטן», «בלי לקטוז», «ללא תוספת
  סוכר», «vegan»): the business carries that diet tag (the same condition as
  the «טבעוני» chip, producer_listing.diet_axis_condition), OR its text says
  so: the word for vegan / vegetarian, the claim «ללא X» written together for
  the others (services/free_from_claim.py). MEH-4342, MEH-4467.
* an ALLERGEN-FREE phrase («בלי בוטנים», «ללא שומשום», «אלרגיה לאגוזים»): the
  business has a product whose owner filled the allergen list and declared
  neither «מכיל» nor «עלול להכיל» that allergen, OR its text makes the claim
  «ללא X» together. The
  owner's declaration only — shown «לפי הצהרת בית העסק», never verified.
  MEH-4342.
* any other «ללא X» («ללא חיטה», «בלי שמרים»): no mark exists, so only the
  claim in the text counts. MEH-4467.
* a FILLER word («ליד», «קרוב», «אליי», «איפה», «קונים»): dropped, unless the
  query is nothing but filler — then it is searched as typed.
* every other token: the MEH-1664 per-token text match, unchanged.

Fallback (Algolia's removeWordsIfNoResults, «lastWords»)
--------------------------------------------------------
fallback_queries() yields shorter queries to try, in order, when the full one
finds nothing: the other keyboard layout first (MEH-3415), then the query with
its misspelt product words corrected (MEH-1665, app/services/spelling.py),
then the last text word dropped one at a time (keeping at least one), then the
delivery / pickup phrase — both dropped from the corrected query when there is
one. The city is never dropped, and neither is a diet or allergen phrase:
for someone with coeliac or a nut allergy it is the point of the search. Every candidate is a substring-free re-spelling of the
kept words, so the caller can show it («מציגים תוצאות עבור …») and run it
through the same path. Capped at MAX_FALLBACKS.

# DO NOT make every word optional (OR across tokens) as a fallback — Algolia
# documents that «allOptional» returns noise; dropping words one at a time is
# the shape they recommend for a free-text box.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field

from sqlalchemy import ColumnElement, and_, or_
from sqlalchemy.orm import Session

from app.data.cities import CITY_ALIASES, ISRAEL_CITIES, canonical_city, city_key
from app.data.english_places import MAX_WORDS as MAX_PLACE_WORDS
from app.data.english_places import places_named
from app.data.regions import region_cities
from app.models import Producer, Product
from app.services.free_from_claim import (
    NEGATIONS,
    FreeOf,
    business_says_free_of,
    not_declared,
    product_agrees,
    product_says_free_of,
)
from app.utils.hebrew_search import MAX_TOKENS, layout_alternative, normalise

MAX_FALLBACKS = 4

# Longest city name in words («מודיעין מכבים רעות» after separators fold).
_MAX_CITY_WORDS = 3
_CITY_PREFIXES = ("ב", "ל", "מ", "ו")
_KNOWN_CITY_KEYS = {city_key(c) for c in (*ISRAEL_CITIES, *CITY_ALIASES)}

# Phrases, longest first. Each value is the group kind.
_PHRASES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("משלוח", "לכל", "הארץ"), "delivery"),
    (("משלוחים", "לכל", "הארץ"), "delivery"),
    (("איסוף", "עצמי"), "pickup"),
    (("עד", "הבית"), "delivery"),
    (("לכל", "הארץ"), "delivery"),
    (("משלוח",), "delivery"),
    (("משלוחים",), "delivery"),
    (("שליח",), "delivery"),
    (("שליחויות",), "delivery"),
    (("הביתה",), "delivery"),
    (("איסוף",), "pickup"),
)

# English words a visitor types for what the site lists in Hebrew. A short
# list on purpose (Sapir: free options only — no translation API); the
# English text still matches too, so «Shira's Cakes» is found by «cakes».
ENGLISH_WORDS: dict[tuple[str, ...], tuple[str, ...]] = {
    ("olive", "oil"): ("שמן", "זית"),
    ("honey",): ("דבש",),
    ("eggs",): ("ביצים",),
    ("egg",): ("ביצים",),
    ("bread",): ("לחם",),
    ("sourdough",): ("מחמצת",),
    ("cheese",): ("גבינה",),
    ("wine",): ("יין",),
    ("vegetables",): ("ירקות",),
    ("veggies",): ("ירקות",),
    ("fruit",): ("פירות",),
    ("fruits",): ("פירות",),
    ("cake",): ("עוגה",),
    ("cakes",): ("עוגות",),
    ("cookies",): ("עוגיות",),
    ("coffee",): ("קפה",),
    ("organic",): ("אורגני",),
    ("dates",): ("תמרים",),
    ("meat",): ("בשר",),
    ("workshop",): ("סדנה",),
    ("workshops",): ("סדנאות",),
}
_MAX_ENGLISH_WORDS = 2

# MEH-4342 — diet phrases → a code of app/diet_tags.py. Matched before every
# other reading, on up to _MAX_TAG_WORDS tokens, with «-» read as a space
# («ללא-גלוטן»). Only the five registry tags: «דל פחמימות» is NOT here
# (MEH-2047 withdrew it as a claim).
_SENSITIVE = ("אלרגיה ל", "אלרגי ל", "אלרגית ל", "רגישות ל", "רגיש ל", "רגישה ל")


def _negated(*words: str) -> list[str]:
    return [f"{n} {w}" for n in NEGATIONS for w in words]


def _sensitive(*words: str) -> list[str]:
    return [f"{s}{w}" for s in _SENSITIVE for w in words]


DIET_PHRASES: dict[str, str] = {
    **{
        w: "vegan"
        for w in ("טבעוני", "טבעונית", "טבעוניים", "טבעוניות", "טבעונות", "vegan")
    },
    **{
        w: "vegetarian"
        for w in (
            "צמחוני",
            "צמחונית",
            "צמחוניים",
            "צמחוניות",
            "צמחונות",
            "vegetarian",
        )
    },
    **{
        w: "gluten_free"
        for w in (
            *_negated("גלוטן"),
            *_sensitive("גלוטן"),
            "צליאק",
            "צליאקים",
            "לצליאק",
            "לצליאקים",
            "חולי צליאק",
            "לחולי צליאק",
            "celiac",
            "coeliac",
            "gluten free",
        )
    },
    **{
        w: "lactose_free"
        for w in (*_negated("לקטוז"), *_sensitive("לקטוז"), "lactose free")
    },
    **{w: "no_added_sugar" for w in (*_negated("סוכר", "תוספת סוכר"), "sugar free")},
}

# MEH-4342 — what an allergic person types → a code of app/allergens.py.
# Only after a negation or «אלרגיה ל…»: a bare «ביצים» or «חלב» is a product.
# Gluten is a diet tag above, so it is not repeated here.
_ALLERGEN_WORDS: dict[str, tuple[str, ...]] = {
    "peanuts": ("בוטנים", "בוטן"),
    "tree_nuts": ("אגוזים", "אגוזי עץ"),
    "sesame": ("שומשום",),
    "eggs": ("ביצים", "ביצה"),
    "milk": ("חלב", "מוצרי חלב"),
    "soy": ("סויה",),
    "fish": ("דגים",),
    "crustaceans": ("סרטנים",),
    "molluscs": ("רכיכות",),
    "celery": ("סלרי",),
    "mustard": ("חרדל",),
    "sulphites": ("סולפיטים",),
    "lupin": ("תורמוס",),
    "fava_beans": ("פול",),
}
ALLERGEN_PHRASES: dict[str, str] = {
    phrase: code
    for code, words in _ALLERGEN_WORDS.items()
    for phrase in (*_negated(*words), *_sensitive(*words))
}
_ALLERGEN_ENGLISH: dict[str, tuple[str, ...]] = {
    "peanuts": ("peanut",),
    "tree_nuts": ("nut",),
    "sesame": ("sesame",),
    "eggs": ("egg",),
    "milk": ("dairy", "milk"),
    "soy": ("soy",),
}
ALLERGEN_PHRASES.update(
    {
        f"{word} free": code
        for code, words in _ALLERGEN_ENGLISH.items()
        for word in words
    }
)
# MEH-4467 — what a text must be free of to count for a code.
# «vegan» and «vegetarian» are not here: they are said by the word itself.
_FREE_OF: dict[str, FreeOf] = {
    "gluten_free": FreeOf(("גלוטן",), ("gluten",), allergen="gluten"),
    "lactose_free": FreeOf(("לקטוז",), ("lactose",)),
    "no_added_sugar": FreeOf(
        ("סוכר", "תוספת סוכר", "סוכרים"), ("sugar",), contradicted=False
    ),
    **{
        code: FreeOf(words, _ALLERGEN_ENGLISH.get(code, ()), allergen=code)
        for code, words in _ALLERGEN_WORDS.items()
    },
}
# English typed for a diet phrase reads as its Hebrew too (product rows are
# Hebrew), like ENGLISH_WORDS.
_TAG_HEBREW: dict[str, tuple[str, ...]] = {
    "vegan": ("טבעוני",),
    "vegetarian": ("צמחוני",),
    "gluten free": ("ללא", "גלוטן"),
    "lactose free": ("ללא", "לקטוז"),
    "sugar free": ("ללא", "סוכר"),
}
_MAX_TAG_WORDS = 3
# "without": «ללא X» for an X that has no mark (MEH-4467). Kept whole and never
# dropped, like the other two.
TAG_KINDS = ("diet", "allergen", "without")

# Words that say how the person feels about the search, not what they want.
# Each is a word nobody names a product or a business by.
FILLER_WORDS = frozenset(
    {
        # MEH-3637: «bread in Haifa», «cheese near Safed».
        "in",
        "near",
        "around",
        "ליד",
        "קרוב",
        "קרובה",
        "קרובים",
        "אליי",
        "אלי",
        "אצלי",
        "איפה",
        "קונים",
        "לקנות",
        "קניה",
        "קנייה",
        "מחפש",
        "מחפשת",
        "מחפשים",
        "רוצה",
        "באזור",
        "אזור",
        "הכי",
        "מומלץ",
        "מומלצת",
        "מומלצים",
        "של",
        "עם",
        "את",
        "יש",
        "מי",
        "מה",
        "צריך",
        "צריכה",
    }
)


@dataclass(frozen=True)
class Group:
    """One unit of the reading. `words` are the tokens as typed."""

    kind: str  # "text" | "city" | "region" | "delivery" | "pickup" | one of TAG_KINDS
    words: tuple[str, ...]
    city: str | None = None
    # "diet": a diet_tags.py code. "allergen": an allergens.py code.
    # "without": the word itself.
    code: str | None = None
    # "region": the region's cities. "text": a Hebrew reading of English words.
    cities: tuple[str, ...] = ()
    alt: tuple[str, ...] = ()
    # «וחלב» after «בלי גלוטן»: the «בלי» before it holds for it too (MEH-4467).
    carried: bool = False


@dataclass(frozen=True)
class ParsedQuery:
    groups: tuple[Group, ...] = field(default_factory=tuple)

    @property
    def text_words(self) -> list[str]:
        # An English word on the list reads as its Hebrew (product rows are
        # Hebrew); everything else as typed.
        return [w for g in self.groups if g.kind == "text" for w in (g.alt or g.words)]

    @property
    def city(self) -> str | None:
        return next((g.city for g in self.groups if g.kind == "city"), None)

    @property
    def place_cities(self) -> list[str]:
        """The named city, or a named region's cities — scopes «איסוף»."""
        if self.city:
            return [self.city]
        return [c for g in self.groups if g.kind == "region" for c in g.cities]

    def tag_words(self) -> str:
        """Only the diet / allergen / «ללא X» part, as typed: what every
        fallback must still satisfy (MEH-4467)."""
        return " ".join(w for g in self.groups if g.kind in TAG_KINDS for w in g.words)

    def spelled(self) -> str:
        """The kept words, in the order typed — what the person is told."""
        return " ".join(w for g in self.groups for w in g.words)


def _city_at(tokens: list[str], i: int) -> tuple[int, str] | None:
    """The longest city span starting at tokens[i]: (length, canonical)."""
    for n in range(min(_MAX_CITY_WORDS, len(tokens) - i), 0, -1):
        span = tokens[i : i + n]
        candidates = [" ".join(span)]
        first = span[0]
        if len(first) > 2 and first[0] in _CITY_PREFIXES:
            candidates.append(" ".join([first[1:], *span[1:]]))
        for candidate in candidates:
            if city_key(candidate) in _KNOWN_CITY_KEYS:
                return n, canonical_city(candidate) or candidate
    return None


def _region_at(tokens: list[str], i: int) -> tuple[int, list[str]] | None:
    """A region word («נגב», «בגליל», «עמק חפר»): (length, its cities)."""
    for n in (2, 1):
        span = tokens[i : i + n]
        if len(span) < n:
            continue
        candidates = [" ".join(span)]
        if len(span[0]) > 2 and span[0][0] in _CITY_PREFIXES:
            candidates.append(" ".join([span[0][1:], *span[1:]]))
        for candidate in candidates:
            cities = region_cities(candidate)
            if cities:
                return n, cities
    return None


def _english_at(tokens: list[str], i: int) -> tuple[int, tuple[str, ...]] | None:
    for n in range(_MAX_ENGLISH_WORDS, 0, -1):
        span = tuple(t.lower() for t in tokens[i : i + n])
        if len(span) == n and span in ENGLISH_WORDS:
            return n, ENGLISH_WORDS[span]
    return None


def _english_place_at(tokens: list[str], i: int) -> tuple[int, Group] | None:
    """MEH-3637 — a place typed in English: (length, how it is read)."""
    for n in range(min(MAX_PLACE_WORDS, len(tokens) - i), 0, -1):
        words = tuple(tokens[i : i + n])
        names = places_named(" ".join(words))
        for name in names:
            if city_key(name) in _KNOWN_CITY_KEYS:
                return n, Group("city", words, city=canonical_city(name) or name)
        for name in names:
            cities = region_cities(name)
            if cities:
                return n, Group("region", words, cities=tuple(cities))
        if names:
            return n, Group("text", words, alt=tuple(names[0].split()))
    return None


def _tag_key(tokens: list[str]) -> str:
    """The phrase as the dictionaries write it: «וללא־גלוטן,» → «ללא גלוטן»."""
    key = " ".join(re.sub("[-־,.;!?]", " ", " ".join(tokens)).lower().split())
    return key[1:] if key.startswith(tuple(f"ו{n} " for n in NEGATIONS)) else key


def _tag_named(key: str) -> tuple[str, str] | None:
    if key in DIET_PHRASES:
        return "diet", DIET_PHRASES[key]
    if key in ALLERGEN_PHRASES:
        return "allergen", ALLERGEN_PHRASES[key]
    return None


def _tag_at(tokens: list[str], i: int) -> tuple[int, str, str] | None:
    """A diet, allergen-free or other «ללא X» phrase: (length, kind, code)."""
    for n in range(min(_MAX_TAG_WORDS, len(tokens) - i), 0, -1):
        tag = _tag_named(_tag_key(tokens[i : i + n]))
        if tag:
            return n, *tag
    for n in range(1, min(2, len(tokens) - i) + 1):  # «ללא־חיטה», «ללא חיטה»
        words = _tag_key(tokens[i : i + n]).split()
        if len(words) == 2 and words[0] in NEGATIONS:
            return n, "without", words[1]
    return None


def _also_free_of(
    before: Group | None, tokens: list[str], i: int
) -> tuple[int, Group] | None:
    """«בלי גלוטן וחלב»: the milk is avoided too, not looked for (MEH-4467)."""
    if before is None or before.kind not in TAG_KINDS:
        return None
    first = _tag_key(list(before.words)).split()[0]
    if first not in NEGATIONS and not before.carried:
        return None
    if tokens[i] == "או" and i + 1 < len(tokens):
        n, word = 2, tokens[i + 1]
    elif tokens[i].startswith("ו"):
        n, word = 1, tokens[i][1:]
    elif tokens[i - 1].endswith(","):  # «בלי גלוטן, חלב»
        n, word = 1, tokens[i]
    else:
        return None
    tag = _tag_named(_tag_key([NEGATIONS[0], word]))
    if tag is None:
        return None
    return n, Group(tag[0], tuple(tokens[i : i + n]), code=tag[1], carried=True)


def _phrase_at(tokens: list[str], i: int) -> tuple[int, str] | None:
    for words, kind in _PHRASES:
        if tuple(tokens[i : i + len(words)]) == words:
            return len(words), kind
    return None


def _tag_or_phrase_at(tokens: list[str], i: int) -> tuple[int, Group] | None:
    """A diet tag, or a delivery / pickup phrase: (length, how it is read)."""
    tag = _tag_at(tokens, i)
    if tag:
        n, kind, code = tag
        words = tuple(tokens[i : i + n])
        alt = _TAG_HEBREW.get(" ".join(words).lower(), ())
        return n, Group(kind, words, code=code, alt=alt)
    phrase = _phrase_at(tokens, i)
    if phrase:
        n, kind = phrase
        return n, Group(kind, tuple(tokens[i : i + n]))
    return None


def parse_query(query: str) -> ParsedQuery:
    """Split a query into city / delivery / pickup / text groups.

    Same token cap as tokenize() (MAX_TOKENS), applied AFTER filler words are
    dropped, so «איפה קונים שמן זית» still keeps both content words.
    """
    tokens = normalise(query).split()
    groups: list[Group] = []
    fillers: list[str] = []
    seen_city = False
    # MEH-3637: a place written in Hebrew is the place of the query, wherever it
    # stands («Carmel בחיפה»); an English one beside it stays text.
    hebrew_place = any(
        _city_at(tokens, k) or _region_at(tokens, k) for k in range(len(tokens))
    )
    i = 0
    while i < len(tokens):
        before = groups[-1] if groups else None
        meaning = _also_free_of(before, tokens, i) or _tag_or_phrase_at(tokens, i)
        if meaning:
            n, group = meaning
            groups.append(group)
            i += n
            continue
        city = None if seen_city else _city_at(tokens, i)
        if city:
            n, name = city
            groups.append(Group("city", tuple(tokens[i : i + n]), city=name))
            seen_city = True
            i += n
            continue
        region = None if seen_city else _region_at(tokens, i)
        if region:
            n, cities = region
            groups.append(
                Group("region", tuple(tokens[i : i + n]), cities=tuple(cities))
            )
            seen_city = True
            i += n
            continue
        english = _english_at(tokens, i)
        if english:
            n, hebrew = english
            groups.append(Group("text", tuple(tokens[i : i + n]), alt=hebrew))
            i += n
            continue
        place = None if seen_city or hebrew_place else _english_place_at(tokens, i)
        if place:
            n, group = place
            groups.append(group)
            # A small locality read as words leaves the place open: «Adi cakes
            # Haifa» is still about Haifa.
            seen_city = group.kind != "text"
            i += n
            continue
        if tokens[i].lower() in FILLER_WORDS:
            fillers.append(tokens[i])
        else:
            groups.append(Group("text", (tokens[i],)))
        i += 1
    if not groups:
        # Nothing but filler: search it as typed rather than match everything.
        groups = [Group("text", (w,)) for w in fillers]
    return ParsedQuery(tuple(_cap_words(groups)))


def _cap_words(groups: list[Group]) -> list[Group]:
    """At most MAX_TOKENS words in total — the same OR-branch bound as before.

    MEH-4342: a diet or allergen phrase is kept whatever its position, and its
    words come out of the budget first: «… ללא גלוטן» typed after five other
    words is the one part of the query that must not be lost. Its own OR
    branches are bounded by _MAX_TAG_WORDS per phrase.
    """
    budget = MAX_TOKENS - sum(len(g.words) for g in groups if g.kind in TAG_KINDS)
    kept: list[Group] = []
    total = 0
    full = False
    tags: set[tuple[str, str | None]] = set()
    for g in groups:
        if g.kind in TAG_KINDS:
            # MEH-4900: the same diet twice asks the same thing twice.
            if (g.kind, g.code) not in tags:
                tags.add((g.kind, g.code))
                kept.append(g)
            continue
        if full or total + len(g.words) > budget:
            full = True
            continue
        kept.append(g)
        total += len(g.words)
    return kept


def _group_condition(
    db: Session, group: Group, place: list[str]
) -> ColumnElement[bool]:
    # Imported here: producer_listing imports this module inside a function,
    # and the per-token match and the filters live there (one owner each).
    from app.services import listing_delivery_filters as delivery
    from app.services import producer_listing as pl

    text = and_(*[pl._token_search_filter(db, w) for w in group.words])
    if group.alt:
        alt = and_(*[pl._token_search_filter(db, w) for w in group.alt])
        text = or_(text, alt)
    if group.kind == "city" and group.city:
        return or_(delivery._near_city_condition(group.city), text)
    if group.kind == "region":
        return or_(*[delivery._near_city_condition(c) for c in group.cities], text)
    if group.kind == "delivery":
        return or_(delivery._has_delivery_condition(), text)
    if group.kind == "pickup":
        return or_(delivery._pickup_condition(place or None), text)
    tag = _business_tag_condition(group)
    if tag is not None:
        return or_(tag, text)
    return text


def free_of_words(group: Group) -> FreeOf | None:
    """MEH-4467 — what a text must say it is free of to count for this group;
    None for a group that is matched by its own words."""
    if group.kind == "without" and group.code:
        return FreeOf((group.code,))
    return _FREE_OF.get(group.code or "") if group.kind in TAG_KINDS else None


def product_free_of(group: Group) -> ColumnElement[bool]:
    """The product is free of what the group names: by the owner's mark, or by
    its own text. Only for a group free_of_words() knows."""
    free_of = free_of_words(group)
    assert free_of is not None  # noqa: S101 — the caller's filter
    text = product_says_free_of(free_of)
    tag = product_tag_condition(group)
    return text if tag is None else or_(tag, text)


def _free_of_all(groups: list[Group]) -> ColumnElement[bool]:
    """ONE public product is free of all of them, as allergen_free_condition
    asks: a gluten-free cookie and a milk-free soup are nothing to eat for
    someone who avoids both. What the business says of itself covers its
    products, except one that says it contains it, so a shop whose every
    product does is not found by its own claim. A shop that shows no products
    is taken at its word. (`Producer.products` holds public products only.)"""
    by_business, by_product = [], []
    for group in groups:
        free_of = free_of_words(group)
        assert free_of is not None  # noqa: S101 — the caller's filter
        said = business_says_free_of(free_of)
        by_business.append(said)
        by_product.append(
            or_(product_free_of(group), and_(said, product_agrees(free_of)))
        )
    return or_(
        and_(*by_business, ~Producer.products.any()),
        Producer.products.any(and_(*by_product)),
    )


def _business_tag_condition(group: Group) -> ColumnElement[bool] | None:
    """MEH-4342 — the business carries a diet group's tag («טבעוני»). What must
    be left out («ללא X») is asked of one product, in _free_of_all."""
    from app.services import producer_listing as pl

    if group.kind == "diet" and group.code:
        return pl.diet_axis_condition(group.code)
    return None


def allergen_free_product(code: str) -> ColumnElement[bool]:
    """MEH-4342 — a published product whose owner filled the allergen info and
    declared neither «מכיל» nor «עלול להכיל» `code`.

    NULL `allergens` alone means «לא ציין», never «אין» (allergens.py), so a
    product counts only with a list or the explicit «אין אלרגנים מהרשימה»
    (MEH-3445).
    """
    return and_(
        Product.on_public_page(),  # MEH-3926
        or_(Product.no_allergens.is_(True), Product.allergens.is_not(None)),
        not_declared(code),
    )


def allergen_free_condition(codes: list[str]) -> ColumnElement[bool]:
    """MEH-4360 — the business has at least ONE product free of every code in
    `codes`, by the owner's own declaration (allergen_free_product per code).
    One product for all codes: a peanut-free cake and a sesame-free bread do
    not make a business safe for someone allergic to both. Read by the
    listing's ?allergen_free= (producer_listing.build_producers_query)."""
    return Producer.products.any(and_(*(allergen_free_product(c) for c in codes)))


def product_tag_condition(group: Group) -> ColumnElement[bool] | None:
    """The product row itself carries a diet / allergen-free group's tag —
    for /search's product hits. The text side is OR-ed in by the caller. None for any other group."""
    from app.services import producer_listing as pl

    if group.kind == "diet" and group.code:
        return pl.product_diet_condition(group.code)
    if group.kind == "allergen" and group.code:
        return allergen_free_product(group.code)
    return None


def search_condition(db: Session, query: str) -> ColumnElement[bool] | None:
    """The whole query's condition on Producer, or None for an empty query."""
    parsed = parse_query(query)
    if not parsed.groups:
        return None
    place = parsed.place_cities
    avoided = [g for g in parsed.groups if free_of_words(g) is not None]
    rest = [_group_condition(db, g, place) for g in parsed.groups if g not in avoided]
    return and_(*rest, *([_free_of_all(avoided)] if avoided else []))


def filter_condition(db: Session, parsed: ParsedQuery) -> ColumnElement[bool] | None:
    """Only the place / delivery / pickup groups — for /search's product hits,
    whose text and diet / allergen words are matched on the product row
    itself (product_tag_condition)."""
    place = parsed.place_cities
    conds = [
        _group_condition(db, g, place)
        for g in parsed.groups
        if g.kind != "text" and g.kind not in TAG_KINDS
    ]
    return and_(*conds) if conds else None


def _relaxations(parsed: ParsedQuery) -> Iterator[ParsedQuery]:
    groups = list(parsed.groups)
    # 1. Drop the last text word, one at a time, keeping at least one.
    while sum(g.kind == "text" for g in groups) > 1:
        last = max(i for i, g in enumerate(groups) if g.kind == "text")
        groups = groups[:last] + groups[last + 1 :]
        yield ParsedQuery(tuple(groups))
    # 2. Then the delivery / pickup phrase. Never the city: a place is a
    # hard filter (Wolt, Airbnb), and «גבינה חיפה» must not answer with a
    # Tel Aviv cheese shop.
    for kind in ("delivery", "pickup"):
        if any(g.kind == kind for g in groups) and len(groups) > 1:
            groups = [g for g in groups if g.kind != kind]
            yield ParsedQuery(tuple(groups))


def fallback_queries(
    query: str, spell: Callable[[str], str | None] | None = None
) -> Iterator[str]:
    """Queries to try, in order, when `query` found nothing: the other
    keyboard layout, then the spelling-corrected query (MEH-1665, `spell` is
    spelling.correct_query bound to a session; called only if the layout
    re-read found nothing too), then shorter queries."""
    alternative = layout_alternative(query)
    if alternative:
        yield alternative
    corrected = spell(query) if spell else None
    if corrected:
        yield corrected
    yielded = 0
    seen = {query.strip(), corrected or ""}
    # MEH-1665: drop words from the corrected query — «גבינע צפתית אורגנית»
    # must reach «גבינה צפתית», not «גבינע צפתית».
    for relaxed in _relaxations(parse_query(corrected or query)):
        text = relaxed.spelled()
        if text and text not in seen:
            seen.add(text)
            yield text
            yielded += 1
            if yielded == MAX_FALLBACKS:
                return
