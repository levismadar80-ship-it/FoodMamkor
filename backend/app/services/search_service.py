"""
Module:   search_service
Purpose:  The one entry point for finding businesses: text + filters + sort in,
          (rows, total) out. Every caller that searches or filters the public
          business list goes through `search()`; the free-text reading the hero
          dropdown shares with it is `text_condition()`. `build_search_document()`
          is the one place that says what a business looks like to a search
          engine.
Touches:  Nothing by itself — delegates to producer_listing.build_producers_query
          (the Postgres implementation) and natural_search.search_condition.
Does NOT: hold any filter SQL. The conditions stay where they are
          (producer_listing, natural_search); this module is the seam in front
          of them.
Related:  app/routers/producers.py (GET /producers), app/routers/search.py
          (hero dropdown + /search), app/services/mcp_directory.py
          (search_businesses tool).
History:  MEH-4366 (creation, Sapir 6/12/2026: build search so a future engine
          swap touches one layer). MEH-4562: the results page corrects a
          misspelt word before the meaning-based fallback, as the hero
          dropdown does, and says which word it searched for.

Why a seam and not an engine
----------------------------
Meilisearch and Typesense both document the same migration shape: the
database stays the source of truth and the engine is a copy built from it
(meilisearch.com/docs/resources/migration/postgresql_migration,
typesense.org/docs/guide/postgres-typesense-migration-fts.html). So the
swap needs two things to exist first: one function every search goes through
(`search`) and one function that turns a business into the document an engine
would index (`build_search_document`). Postgres is enough today (routers/
search.py: plain ILIKE until ~10k rows), and a second server costs money.

# DO NOT build producer search SQL anywhere else. A new filter axis is a field
# on SearchFilters plus its condition in producer_listing; a route that calls
# build_producers_query directly bypasses the seam an engine swap relies on.
"""

from __future__ import annotations

import logging

from contextvars import ContextVar
from dataclasses import asdict, dataclass, replace
from datetime import date, datetime
from collections.abc import Sequence
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, or_, select
from sqlalchemy.orm import Session

from app.cuisine_styles import CUISINE_STYLES
from app.kashrut_supervisors import SUPERVISOR_CODES
from app.models import Producer
from app.allergens import FILTER_ALLERGENS
from app.services import llm_query_fallback, semantic_search
from app.services.available_on import day_filters, day_question
from app.services.listing_extra_filters import PRICE_LIMITS
from app.services.natural_search import parse_query, search_condition
from app.services.offer_supply import OFFER_KEYS
from app.services.producer_listing import (
    build_producers_query,
    is_business,
    listing_queries,
)
from app.services.spelling import correct_query  # MEH-1665, MEH-4562
from app.utils.hebrew_search import layout_alternative, sign_spellings
from app.utils.pasted_text import search_text
from app.utils.sql import LIKE_ESCAPE, escape_like

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SearchFilters:
    """Every axis GET /producers accepts, by the name build_producers_query reads.

    None means "not asked". A False is a real answer on the axes that have a
    complement (kosher=False is «not verified kosher»), so it is passed on
    exactly as given.
    """

    # text
    search_q: str | None = None
    # place
    lat: float | None = None
    lng: float | None = None
    radius_km: float | None = None
    require_physical: bool = False
    city: str | None = None
    cities: list[str] | None = None
    near_city: str | None = None
    # what and how
    category: list[int] | None = None
    delivery_city: str | None = None
    delivery_cities: list[str] | None = None
    delivery_day: str | None = None
    delivery_days: list[str] | None = None
    has_delivery: bool | None = None
    free_delivery: bool | None = None  # MEH-4074: «משלוח חינם», also from a total
    delivery_nationwide: bool | None = None  # MEH-4467: «משלוח לכל הארץ»
    accessible_entrance: bool | None = None  # MEH-4467: «כניסה נגישה»
    pickup_points: bool | None = None
    on_site: bool | None = None
    open_for_orders_now: bool | None = None
    site_orders: bool | None = None
    order_date: date | str | None = None
    available_on: date | None = None  # MEH-4074: «מתי?», any way to receive
    availability_state: str | None = None
    in_season: bool | None = None
    # offers
    rescue_today: bool | None = None
    group_buy: bool | None = None
    event: bool | None = None
    experience: bool | None = None
    # trust
    verified: bool | None = None
    well_rated: bool | None = None  # MEH-4467: «דירוג 4 ומעלה»
    price_up_to: int | None = None  # MEH-4467: a product up to this price
    kosher: bool | None = None
    kosher_level: str | None = None  # MEH-4367: «מהדרין ומעלה»
    kashrut_dairy: str | None = None  # MEH-4367: dairy / meat / parve
    grass_fed: bool | None = None
    # diet
    gluten_free: bool | None = None
    vegan: bool | None = None
    vegetarian: bool | None = None
    vegan_all: bool | None = None
    vegetarian_all: bool | None = None
    lactose_free: bool | None = None
    no_added_sugar: bool | None = None
    low_carb: bool | None = None
    allergen_free: list[str] | None = None  # MEH-4360
    cuisine: Sequence[str] | None = None  # MEH-4368: «סגנון מטבח», OR within
    supervisor: Sequence[str] | None = None  # MEH-4467: «מי משגיח», OR within
    open_saturday: bool | None = None  # MEH-4475: «פתוח בשבת»
    no_kashrut_certificate: bool | None = None  # MEH-4476: «בלי תעודת כשרות»
    # paging and order
    sort: str | None = None
    limit: int = 100
    offset: int = 0
    exclude: UUID | str | None = None
    # MEH-2109: cursor paging — leave out businesses created after this moment.
    created_before: datetime | None = None
    # MEH-2109: only businesses changed or added at or after this moment.
    updated_since: datetime | None = None
    # MEH-4369: internal — only these businesses. Set by the meaning-based
    # fallback, never read from a request.
    ids: list[UUID] | None = None

    def __post_init__(self) -> None:
        # MEH-4467: cleaned once here, so every step of the chain (spelling,
        # meaning, the model) reads the same text as the keyword query.
        # object.__setattr__: the documented way to set a field of a frozen dataclass.
        if self.search_q is not None:
            object.__setattr__(self, "search_q", search_text(self.search_q) or None)

    def as_kwargs(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class SearchResult:
    """One page of the public business list.

    `corrected_query` is the query the rows were found for when it is not the
    one asked (a misspelt word corrected, MEH-4562); None otherwise. The
    results page shows it with «מציגים תוצאות עבור …».

    `related` is True when nothing matched the words and the rows are the
    meaning-based or model-based guess (MEH-4369 / MEH-4341). The results page
    must then say that nothing was found before it shows them, as Amazon's
    «No results for … Results for related searches» does (Baymard «no results
    page»: a fallback shown as a match reads as a successful search, 15/12).
    """

    rows: list[Producer]
    total: int
    corrected_query: str | None = None
    related: bool = False


# Set by a caller whose transaction is read-only and who will not wait for a
# second model (services/chat_public_tools.py): the words and their spelling
# only, nothing logged and nothing committed.
WORDS_ONLY: ContextVar[bool] = ContextVar("search_words_only", default=False)


def search(db: Session, filters: SearchFilters) -> tuple[list[Producer], int]:
    """The public business list for these filters: (page of rows, total).
    The same as search_result(), for callers that do not show a correction."""
    result = search_result(db, filters)
    return result.rows, result.total


def search_result(
    db: Session,
    filters: SearchFilters,
    *,
    as_typed: bool = False,
    ai_fallbacks: bool = True,
    log_search: bool = True,
) -> SearchResult:
    """The public business list for these filters, and the corrected query
    when the rows are for one.

    The chain on a zero result for a text search: keyword (natural_search,
    with the keyboard-layout re-read inside build_producers_query) →
    the misspelt word corrected to a catalog word (MEH-4562, the dropdown's
    MEH-1665 step) → _semantic_fallback (MEH-4369) → _llm_fallback
    (MEH-4341). Each step runs only when the one before found nothing, and
    each fails open to the zero. `as_typed` («לחפש בכל זאת») skips the
    spelling step, as `as_typed` does on GET /search. `ai_fallbacks=False`
    stops before the last two steps: they send the words to Google and to a
    second paid model call. WORDS_ONLY (the site chat) does the same and also
    leaves the words out of the search report: the chat keeps no questions.
    `log_search=False` only leaves them out of the report: a bot or our own
    browser tests, which are not customers (MEH-4467).

    # DO NOT move the spelling step after the meaning-based fallback: meaning
    # returns at most semantic_search.TOP_K businesses, so a typo of a word
    # with more businesses than that lost the rest («שמן זיית»: 4 of 9).
    """
    words_only = WORDS_ONLY.get()
    rows, total = build_producers_query(
        db, log_search=log_search and not words_only, **filters.as_kwargs()
    )
    text = (filters.search_q or "").strip()
    if total or not text:
        return SearchResult(rows, total)
    if not as_typed:
        corrected = _spelling_fallback(db, filters, text)
        if corrected is not None:
            return corrected
    if words_only or not ai_fallbacks:
        return SearchResult(rows, total)
    try:
        found = _semantic_fallback(db, filters)
    except Exception:  # noqa: BLE001 — fail-open: the 0 stands (MEH-4369)
        db.rollback()
        logger.warning("[SEMANTIC] fallback failed", exc_info=True)
        found = None
    if found:
        return SearchResult(*found, related=True)
    try:
        found = _llm_fallback(db, filters)
    except Exception:  # noqa: BLE001 — fail-open: the 0 stands (MEH-4341)
        db.rollback()
        logger.warning("[LLM-SEARCH] fallback failed", exc_info=True)
        found = None
    return SearchResult(*found, related=True) if found else SearchResult(rows, total)


# MEH-4239: the filters a count is shown for, by GET /producers parameter.
# A cuisine is added to the ones already on (OR), the way the list reads it.
FACET_FLAGS = (
    "has_delivery",
    "free_delivery",
    "delivery_nationwide",
    "accessible_entrance",
    "well_rated",
    "pickup_points",
    "on_site",
    "site_orders",
    "open_for_orders_now",
    "open_saturday",
    "verified",
    "kosher",
    "no_kashrut_certificate",
    "grass_fed",
    "gluten_free",
    "vegan",
    "vegetarian",
    "vegan_all",
    "vegetarian_all",
    "lactose_free",
    "no_added_sugar",
    "low_carb",
    "in_season",
    *OFFER_KEYS,
)


def _facet_changes(filters: SearchFilters) -> dict[str, dict[str, Any]]:
    """Each option's key and what turning it on changes in the filters."""
    changes: dict[str, dict[str, Any]] = {key: {key: True} for key in FACET_FLAGS}
    changes["kosher_level:mehadrin"] = {"kosher_level": "mehadrin"}
    for kind in ("dairy", "meat", "parve"):
        changes[f"kashrut_dairy:{kind}"] = {"kashrut_dairy": kind}
    on = list(filters.cuisine or [])
    for code in CUISINE_STYLES:
        changes[f"cuisine:{code}"] = {"cuisine": [*on, code]}
    named = list(filters.supervisor or [])
    for code in SUPERVISOR_CODES:
        changes[f"supervisor:{code}"] = {"supervisor": [*named, code]}
    for limit in PRICE_LIMITS:
        changes[f"price_up_to:{limit}"] = {"price_up_to": limit}
    # One product free of every allergen asked, so each one narrows (AND).
    free_of = list(filters.allergen_free or [])
    for code in FILTER_ALLERGENS:
        changes[f"allergen_free:{code}"] = {"allergen_free": [*free_of, code]}
    return changes


def _count_listings(db: Session, asked: dict[str, dict[str, Any]]) -> dict[str, int]:
    """The total build_producers_query would answer for each set of filters,
    by the same count query, asked together in one statement.

    The numbers next to the filter options ask for about 65 totals at once;
    one query each made 66 round trips, and with a date 857, because the day's
    answers were read again for every option (Sentry MEHAMAKOR-BACKEND-3C).

    # DO NOT write the counts again as FILTER (WHERE ...) over one scan: the
    # conditions would live in a second place and a number could then
    # disagree with the list it leads to.
    """
    days: dict[Any, Any] = {}

    def totals(texts: dict[str, str | None]) -> dict[str, int]:
        columns = []
        for key, text in texts.items():
            filters = asked[key]
            question = day_question(filters)
            if question not in days:
                days[question] = day_filters(db, filters)
            count_q = listing_queries(db, text, days[question], filters)[1]
            columns.append(count_q.scalar_subquery())
        row = db.execute(select(*columns)).one() if columns else ()
        return {key: number or 0 for key, number in zip(texts, row, strict=True)}

    words = {key: search_text(f.get("search_q")) or None for key, f in asked.items()}
    found = totals(words)
    # MEH-3415: a miss is read again on the other keyboard layout, as the list does.
    retry: dict[str, str | None] = {
        key: other
        for key, text in words.items()
        if text and not found[key] and (other := layout_alternative(text.strip()))
    }
    return found | totals(retry)


# The list with nothing more turned on, among the options' keys.
_AS_ASKED = ""


def facet_counts(
    db: Session, filters: SearchFilters, found: SearchResult
) -> dict[str, int] | None:
    """How many businesses the list would show with each option turned on, on
    top of the filters already on (MEH-4239; Baymard 467: the number is the
    number of results the customer will get).

    Counted by the list's own query, so a number cannot disagree with the list
    it leads to. None when `found` is not the keyword result of these filters
    (the meaning-based and AI fallbacks). With a text search, an option that
    counts 0 is left out: the list would then try those fallbacks itself and
    may find something, so 0 is not known (reviewer, 22/12). Fail-open: an
    error leaves the list without numbers.
    """

    text = found.corrected_query or filters.search_q
    try:
        base = replace(filters, search_q=text, limit=0, offset=0)
        changes: dict[str, dict[str, Any]] = {
            _AS_ASKED: {},
            **_facet_changes(filters),
        }
        counts = _count_listings(
            db, {key: replace(base, **c).as_kwargs() for key, c in changes.items()}
        )
        if counts.pop(_AS_ASKED) != found.total:
            return None
    except Exception:  # noqa: BLE001 — fail-open: the list stands without numbers
        db.rollback()
        logger.warning("[FACETS] count failed", exc_info=True)
        return None
    if (text or "").strip():
        return {key: number for key, number in counts.items() if number}
    return counts


def _spelling_fallback(
    db: Session, filters: SearchFilters, text: str
) -> SearchResult | None:
    """The rows for `text` with its misspelt words corrected, every other
    filter unchanged; None when no word was corrected or the corrected query
    finds nothing either. Fail-open: an error leaves the next step to run."""
    try:
        corrected = correct_query(db, text)
        if not corrected or corrected == text:
            return None
        kwargs = filters.as_kwargs()
        kwargs["search_q"] = corrected
        # The search is logged once, as typed, by the first query (MEH-99):
        # the zero-result row is what shows which words people misspell.
        rows, total = build_producers_query(db, **kwargs, log_search=False)
    except Exception:
        db.rollback()
        logger.warning("[SPELLING] results-page correction failed", exc_info=True)
        return None
    return SearchResult(rows, total, corrected) if total else None


def _must_hold(filters: SearchFilters) -> str | None:
    """The part of the text a looser answer may not loosen: «עוגה בלי ביצים»
    can become another cake, never one with eggs (MEH-4467)."""
    return parse_query(filters.search_q or "").tag_words() or None


def _llm_fallback(
    db: Session, filters: SearchFilters
) -> tuple[list[Producer], int] | None:
    """The businesses the fast model's search phrases find, in phrase order,
    through every other filter; None when the model is off or finds nothing.
    """
    # The model call can take seconds: end the read transaction first so the
    # pool connection goes back while it waits (SYSTEM_MAP «What gives first
    # under load» 2). Nothing is pending: the zero rows hold no objects, and
    # the search log already committed.
    db.commit()
    ids = llm_query_fallback.rewrite_ids(db, filters.search_q or "")
    if not ids:
        return None
    # Keyed by the row's id, which mypy sees as a Column, not a UUID.
    order: dict[Any, int] = {pid: i for i, pid in enumerate(ids)}
    kwargs = filters.as_kwargs()
    # REUSES: _semantic_fallback above — the ids go back through the same query.
    kwargs.update(search_q=_must_hold(filters), ids=ids, limit=len(ids), offset=0)
    rows, _ = build_producers_query(db, **kwargs, log_search=False)
    if not rows:
        return None
    rows.sort(key=lambda p: order.get(p.id, len(order)))
    return rows[filters.offset : filters.offset + filters.limit], len(rows)


def _semantic_fallback(
    db: Session, filters: SearchFilters
) -> tuple[list[Producer], int] | None:
    """The businesses closest in meaning to the text that pass every other
    filter, best first; None when the fallback is off or finds nothing.

    The page is cut in Python because the order is the similarity, which SQL
    does not have; at most semantic_search.RANK_CAP ids, so one query; TOP_K are shown.
    """
    ranked = semantic_search.rank(db, filters.search_q or "")
    if not ranked:
        return None
    score = {pid: s for pid, s in ranked}
    kwargs = filters.as_kwargs()
    kwargs.update(
        search_q=_must_hold(filters), ids=list(score), limit=len(score), offset=0
    )
    rows, _ = build_producers_query(db, **kwargs, log_search=False)
    if not rows:
        return None
    rows.sort(key=lambda p: score.get(p.id, 0.0), reverse=True)
    rows = rows[: semantic_search.TOP_K]  # cut after the filters, not before
    return rows[filters.offset : filters.offset + filters.limit], len(rows)


def text_condition(db: Session, text: str) -> ColumnElement[bool] | None:
    """The free-text match /producers?q= uses, for callers that build their own
    grouped result (the hero dropdown). None when the text reads as nothing."""
    return search_condition(db, text)


def dropdown_producers(db: Session, text: str, limit: int) -> list[Producer]:
    """The hero dropdown's business group: the same text match as /producers?q=
    (MEH-4095), ranked by where the words matched.

    Review 15/12 (Baymard autocomplete): «דבש» listed a business whose
    description mentions honey above «כוורת הדבש», because every match after
    the exact name was alphabetical. Search engines rank a match in the name
    above a match in the body text (Algolia «attribute ranking»), so: exact
    name, then a name that starts with the query, then a name that holds it,
    then the rest, each alphabetically.
    """
    cond = text_condition(db, text)
    spellings = sign_spellings(text)
    needles = [escape_like(spelling) for spelling in spellings]
    return (
        db.query(Producer)
        .filter(is_business())  # MEH-2459
        .filter(*([cond] if cond is not None else []))
        # False sorts before True, so each key puts its matches first.
        .order_by(
            Producer.name.notin_(spellings),
            ~or_(*(Producer.name.ilike(f"{n}%", escape=LIKE_ESCAPE) for n in needles)),
            ~or_(*(Producer.name.ilike(f"%{n}%", escape=LIKE_ESCAPE) for n in needles)),
            Producer.name.asc(),
            Producer.id,
        )
        .limit(limit)
        .all()
    )


def _isoformat_or_none(value: Any) -> str | None:
    return value.isoformat() if value else None


def _sorted_unique(values: Any) -> list[str]:
    return sorted({str(v) for v in values or [] if v})


def _listed_products(producer: Any) -> list[Any]:
    """The products a customer can see: no drafts, nothing an admin hid."""
    return [
        p
        for p in (getattr(producer, "products", None) or [])
        if not getattr(p, "is_draft", False)
        and getattr(p, "hidden_by_admin_at", None) is None  # MEH-3926
    ]


def _diet_tags(products: list[Any]) -> list[str]:
    diet = {
        tag: any(bool(getattr(p, column, False)) for p in products)
        for tag, column in (
            ("gluten_free", "is_gluten_free"),
            ("lactose_free", "is_lactose_free"),
            ("no_added_sugar", "is_no_added_sugar"),
            ("vegan", "is_vegan"),
            ("vegetarian", "is_vegetarian"),
        )
    }
    # A vegan product is a vegetarian one too (MEH-1438).
    diet["vegetarian"] = diet["vegetarian"] or diet["vegan"]
    return sorted(tag for tag, on in diet.items() if on)


def build_search_document(producer: Any) -> dict[str, Any]:
    """What a search engine would index for one business.

    Pass a row with categories, products and delivery_areas loaded (the
    /producers query eager-loads them); on an attached row anything else is a
    lazy load per call. Not stored and not indexed today; it exists so an
    engine can be fed from one definition, and so a new axis has an obvious
    place to be added.

    # DO NOT treat `verified` / `kashrut_verified` as final in an engine: the
    # live filters also check expiry at query time (verified_current_condition,
    # _kosher_condition). kashrut_expires_at is carried for that; `verified`
    # is a hint only, re-read from verification_status before trusting it.
    """
    products = _listed_products(producer)
    created_at = getattr(producer, "created_at", None)
    return {
        "id": str(producer.id),
        "slug": getattr(producer, "slug", None),
        "name": producer.name,
        "tagline": getattr(producer, "tagline", None),
        "description": getattr(producer, "description", None),
        "city": getattr(producer, "city", None),
        "categories": _sorted_unique(
            getattr(c, "slug", None)
            for c in getattr(producer, "categories", None) or []
        ),
        "products": _sorted_unique(p.name for p in products),
        "diet": _diet_tags(products),
        "kashrut_badges": _sorted_unique(getattr(producer, "kashrut_badges", None)),
        "kashrut_verified": getattr(producer, "kashrut_verified_at", None) is not None,
        "kashrut_expires_at": _isoformat_or_none(
            getattr(producer, "kashrut_expires_at", None)
        ),
        "kashrut_dairy": getattr(producer, "kashrut_dairy", None),  # MEH-4367
        # MEH-4368
        "cuisine_styles": list(getattr(producer, "cuisine_styles", None) or []),
        "has_delivery": bool(getattr(producer, "offers_delivery", False)),
        "pickup_points": bool(getattr(producer, "pickup_points", False)),
        "delivery_cities": _sorted_unique(
            getattr(a, "city", None)
            for a in getattr(producer, "delivery_areas", None) or []
        ),
        "verified": getattr(producer, "verified_at", None) is not None,
        "avg_rating": float(getattr(producer, "avg_rating", None) or 0),
        "reviews_count": int(getattr(producer, "reviews_count", None) or 0),
        "lat": getattr(producer, "lat", None),
        "lng": getattr(producer, "lng", None),
        "created_at": _isoformat_or_none(created_at),
    }
