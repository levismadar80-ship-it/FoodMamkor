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
          city / delivery / pickup filters (producer_listing._near_city_condition,
          _has_delivery_condition, _pickup_condition). It composes them.
Related:  app/services/producer_listing.py:1255 (_apply_search_filter),
          app/routers/search.py:115 (smart_search), app/data/cities.py:223.
History:  MEH-1665 (spelling correction step in fallback_queries);
          MEH-4095 (creation — 39 of 107 real queries returned nothing on
          1/12/2026; Sapir's screenshot «משלוח שמן זית אשדוד»).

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
one. The city is never dropped. Every candidate is a substring-free re-spelling of the
kept words, so the caller can show it («מציגים תוצאות עבור …») and run it
through the same path. Capped at MAX_FALLBACKS.

# DO NOT make every word optional (OR across tokens) as a fallback — Algolia
# documents that «allOptional» returns noise; dropping words one at a time is
# the shape they recommend for a free-text box.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from dataclasses import dataclass, field

from sqlalchemy import ColumnElement, and_, or_
from sqlalchemy.orm import Session

from app.data.cities import CITY_ALIASES, ISRAEL_CITIES, canonical_city, city_key
from app.data.regions import region_cities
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
    ("gluten", "free"): ("ללא", "גלוטן"),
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
    ("vegan",): ("טבעוני",),
    ("dates",): ("תמרים",),
    ("meat",): ("בשר",),
    ("workshop",): ("סדנה",),
    ("workshops",): ("סדנאות",),
}
_MAX_ENGLISH_WORDS = 2

# Words that say how the person feels about the search, not what they want.
# Each is a word nobody names a product or a business by.
FILLER_WORDS = frozenset(
    {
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

    kind: str  # "text" | "city" | "region" | "delivery" | "pickup"
    words: tuple[str, ...]
    city: str | None = None
    # "region": the region's cities. "text": a Hebrew reading of English words.
    cities: tuple[str, ...] = ()
    alt: tuple[str, ...] = ()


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


def _phrase_at(tokens: list[str], i: int) -> tuple[int, str] | None:
    for words, kind in _PHRASES:
        if tuple(tokens[i : i + len(words)]) == words:
            return len(words), kind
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
    i = 0
    while i < len(tokens):
        phrase = _phrase_at(tokens, i)
        if phrase:
            n, kind = phrase
            groups.append(Group(kind, tuple(tokens[i : i + n])))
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
        if tokens[i] in FILLER_WORDS:
            fillers.append(tokens[i])
        else:
            groups.append(Group("text", (tokens[i],)))
        i += 1
    if not groups:
        # Nothing but filler: search it as typed rather than match everything.
        groups = [Group("text", (w,)) for w in fillers]
    return ParsedQuery(tuple(_cap_words(groups)))


def _cap_words(groups: list[Group]) -> list[Group]:
    """At most MAX_TOKENS words in total — the same OR-branch bound as before."""
    kept: list[Group] = []
    total = 0
    for g in groups:
        if total + len(g.words) > MAX_TOKENS:
            break
        kept.append(g)
        total += len(g.words)
    return kept


def _group_condition(
    db: Session, group: Group, place: list[str]
) -> ColumnElement[bool]:
    # Imported here: producer_listing imports this module inside a function,
    # and the per-token match and the filters live there (one owner each).
    from app.services import producer_listing as pl

    text = and_(*[pl._token_search_filter(db, w) for w in group.words])
    if group.alt:
        text = or_(text, and_(*[pl._token_search_filter(db, w) for w in group.alt]))
    if group.kind == "city" and group.city:
        return or_(pl._near_city_condition(group.city), text)
    if group.kind == "region":
        return or_(*[pl._near_city_condition(c) for c in group.cities], text)
    if group.kind == "delivery":
        return or_(pl._has_delivery_condition(), text)
    if group.kind == "pickup":
        return or_(pl._pickup_condition(place or None), text)
    return text


def search_condition(db: Session, query: str) -> ColumnElement[bool] | None:
    """The whole query's condition on Producer, or None for an empty query."""
    parsed = parse_query(query)
    if not parsed.groups:
        return None
    place = parsed.place_cities
    return and_(*[_group_condition(db, g, place) for g in parsed.groups])


def filter_condition(db: Session, parsed: ParsedQuery) -> ColumnElement[bool] | None:
    """Only the non-text groups (city / delivery / pickup) — for /search's
    product hits, whose text is matched on the product row itself."""
    place = parsed.place_cities
    conds = [_group_condition(db, g, place) for g in parsed.groups if g.kind != "text"]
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
