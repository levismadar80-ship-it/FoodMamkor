"""Smart-search endpoint for the hero autocomplete + /search results page (MEH-13).

Returns grouped matches across producers, producer-products, cities,
categories and, when asked (`offers=true`), events, experiences, open group
buys and bags — capped and rate-limited so the frontend can fire on every
keystroke without abuse.

Matching is plain ILIKE, fine at this scale (~hundreds of producers). pg_trgm
is installed since MEH-1665 and serves only the spelling correction of a
query that found nothing (services/spelling.py); exact matching is unchanged.

MEH-460 Pkg 3: Pydantic schemas live in app.schemas.schemas per ADR-006 R1.

MEH-1664: matching is per-token, not one literal substring — the shared
tokenisation + variant rules live in the helper imported below, and all four
sub-queries here share those semantics with /producers?q=.
"""

from collections.abc import Sequence
from functools import partial
from typing import Any

import structlog

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import ColumnElement, and_, case, func, or_
from sqlalchemy.orm import Session

from app.data.cities import city_variants
from app.data.english_places import places_starting
from app.database import get_db
from app.services.producer_images import first_image  # MEH-3894
from app.services.producer_listing import is_business  # MEH-2459
from app.services.spelling import correct_query  # MEH-1665
from app.models import Category, DeliveryArea, Producer, Product, SearchQuery
from app.rate_limit import limiter
from app.schemas.schemas import (
    CardProductsOut,
    CategoryHit,
    ProducerHit,
    ProductCardOut,
    ProductHit,
    SearchMissIn,
    SearchOut,
)
from app.services.kashrut_claim_words import (  # MEH-2572
    public_product_description,
    public_product_name,
)
from app.services.natural_search import fallback_queries, parse_query
from app.services.offer_search import matching_offers
from app.services.producer_catalog import check_price_limit
from app.services.product_options import is_in_stock
from app.services.product_search import (  # 14/12/2026: product results
    CARDS_MAX,
    PriceChoice,
    ProductSort,
    card_photo_products,
    matching_products,
    product_cards,
    token_conditions,
)
from app.services.search_service import dropdown_producers  # MEH-4366
from app.services.search_terms import normalize_term
from app.services.analytics import is_bot_user_agent
from app.utils.hebrew_search import regular_form, tokenize
from app.utils.pasted_text import search_text
from app.utils.sql import LIKE_ESCAPE, escape_like

logger = structlog.get_logger(__name__)

# MEH-3257 (Sapir 14/11): GET /search/trending and its in-memory cache
# were removed — one IP could steer «חיפושים פופולריים». search_queries rows
# are still written (producer_listing._log_search) for later analysis.
# DO NOT bring back a public "popular searches" list without a per-source cap.

router = APIRouter(tags=["search"])


def _empty() -> SearchOut:
    return SearchOut()


# MEH-252 / MEH-1664 — Hebrew matching now runs per token, and the prefix
# strip lives in the shared helper imported above, so both search paths agree.
#
# MEH-252 originally applied the strip to single-word queries only, on the
# reasoning that "stripping every word's first letter is too aggressive and
# over-matches". That is superseded: the over-match it feared came from OR-ing
# a widened query, whereas the design here ANDs across tokens — every token
# must independently hit some field of the row — so widening one token's
# variant set cannot pull in a row that fails another token. That is what lets
# the strip (and the ה/ת stem) apply to every word of a multi-word query.
#
# MEH-252's other claim was that ILIKE "already handles the singular→plural
# case". True in one direction only: "גבינה" is a substring of "גבינות", so
# singular→plural works — but plural→singular never did, and neither did
# smichut ("גבינת" vs "גבינה"). The ה/ת stem covers smichut in both
# directions; plural→singular stays uncovered by design (see the helper's
# module docstring).


# The per-token matcher moved to services/product_search.py with the product
# query (14/12/2026); the city and category queries below share it.
_token_conditions = token_conditions


def _category_conditions(tokens: list[str]) -> list[Any]:
    """Category names also match on the regular form of a final letter."""
    column = [Category.name]
    return [
        or_(
            *_token_conditions([t], column),
            *_token_conditions([regular_form(t)], column),
        )
        for t in tokens
    ]


@router.get("/search", response_model=SearchOut)
@limiter.limit("60/minute")
def smart_search(  # noqa: PLR0913 — query parameters FastAPI reads
    request: Request,
    q: str = Query("", max_length=200),
    limit: int = Query(8, ge=1, le=20),
    # MEH-3415: «לחפש בכל זאת» — the client asks for the query exactly as
    # typed, with no keyboard-layout re-read.
    as_typed: bool = Query(False),
    # Asked for by a client that draws them. A client that does not would show
    # «nothing found» for a search only an offer matches, in place of the
    # corrected or shortened query it gets today.
    offers: bool = Query(False),
    db: Session = Depends(get_db),
) -> SearchOut:
    q_clean = search_text(q)
    if not q_clean:
        return _empty()
    result = _search_once(db, q_clean, limit, offers)
    if _is_empty(result) and not as_typed:
        # MEH-3415 — nothing for the query as typed: re-read it on the other
        # keyboard layout ("sca" -> "דבש") and try once more. Only on a miss,
        # so a real word with results is never rewritten; corrected_query tells
        # the client which word the results are for.
        # MEH-4095 — then the query with one word less at a time (Algolia's
        # removeWordsIfNoResults); the same note shows «מציגים תוצאות עבור …».
        # MEH-1665 — between the two, a misspelt word corrected to a catalog
        # word («גבינע» → «גבינה»), shown with the same note.
        spell = partial(correct_query, db)
        for alternative in fallback_queries(q_clean, spell):
            corrected = _search_once(db, alternative, limit, offers)
            if not _is_empty(corrected):
                corrected.corrected_query = alternative
                return corrected
    return result


@router.post("/search/miss", status_code=204)
@limiter.limit("20/minute")
def record_search_miss(
    request: Request, data: SearchMissIn, db: Session = Depends(get_db)
) -> None:
    """A search the visitor left in the dropdown after it found nothing.

    GET /search answers every keystroke and writes nothing, so without this
    the admin's «searches that found nothing» held only those that went on to
    /producers?q=. The browser sends the words once, when the search closes
    (frontend/lib/use-search-miss.js). Words with a digit, «@» or «/» may be a
    phone, an email or an address: not kept (search_terms.normalize_term).
    Accepted risk, as there: anyone can post made-up words, and could as well
    search for them.
    """
    words = normalize_term(data.q)
    if words is None or is_bot_user_agent(request.headers.get("user-agent")):
        return
    db.add(SearchQuery(query=words, results_count=0))
    db.commit()


@router.get("/search/card-products", response_model=list[CardProductsOut])
@limiter.limit("60/minute")
def list_card_products(
    request: Request,
    city: str | None = Query(None, max_length=100),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """The products on the photos of the large card, by business (28/12/2026).

    `city`: only businesses in the town or delivering to it, for the swipe
    cards of «הפתיעו אותי» (02/01/2027)."""
    return card_photo_products(db, (city or "").strip() or None)


@router.get("/search/products", response_model=list[ProductCardOut])
@limiter.limit("60/minute")
def search_products(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    q: str = Query("", max_length=200),
    limit: int = Query(CARDS_MAX, ge=1, le=CARDS_MAX),
    as_typed: bool = Query(False),
    sort: ProductSort = Query(ProductSort.best_match),
    price_up_to: int | None = Query(None),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """Products across businesses for the results page (14/12/2026).

    At most CARDS_MAX cards, PER_BUSINESS of one business, each with
    `can_add` when one tap can put it in its business's cart. A query that
    finds nothing as typed is retried the way GET /search retries it (other
    keyboard layout, spelling, one word less), unless `as_typed`.
    `sort` and `price_up_to` (the listing's own limits) go over every match,
    before the cap (30/12/2026).
    """
    check_price_limit(price_up_to)
    q_clean = search_text(q)
    if not q_clean:
        return []
    cards_for = partial(product_cards, by_price=PriceChoice(sort, price_up_to))
    cards = cards_for(db, parse_query(q_clean), q_clean, limit)
    if cards is not None or as_typed:
        return cards or []
    spell = partial(correct_query, db)
    for alternative in fallback_queries(q_clean, spell):
        cards = cards_for(db, parse_query(alternative), alternative, limit)
        if cards is not None:
            return cards
    return []


def _is_empty(result: SearchOut) -> bool:
    return not (
        result.producers
        or result.products
        or result.cities
        or result.categories
        or result.offers
    )


def _names_city(q_clean: str, tokens: list[str], column: Any) -> ColumnElement[bool]:
    """The typed text is in the city's name, or is its English name or the
    start of it («Haif» → «חיפה», MEH-3637)."""
    typed = and_(*_token_conditions(tokens, [column]))
    spellings = {v for name in places_starting(q_clean) for v in city_variants(name)}
    if not spellings:
        return typed
    return or_(typed, func.lower(column).in_(spellings))


_TYPED_TOWN = 0  # the town typed, in any spelling


def _city_rank(q_clean: str, column: Any) -> ColumnElement[int]:
    """0 the town typed, 1 a name that starts with the text (its English name
    too), 2 the text somewhere inside."""
    english = {v for name in places_starting(q_clean) for v in city_variants(name)}
    return case(
        (func.lower(column).in_(city_variants(q_clean)), _TYPED_TOWN),
        (column.ilike(f"{escape_like(q_clean)}%", escape=LIKE_ESCAPE), 1),
        (func.lower(column).in_(english), 1),
        else_=2,
    )


def _producer_hits(rows: Sequence[Producer]) -> list[ProducerHit]:
    return [
        ProducerHit(
            id=p.id,
            name=p.name,
            slug=p.slug,
            city=p.city,
            avg_rating=float(p.avg_rating or 0),
            reviews_count=int(p.reviews_count or 0),
            image=first_image(p.images),  # MEH-3894
        )
        for p in rows
    ]


def _product_hits(rows: Sequence[Product]) -> list[ProductHit]:
    return [
        ProductHit(
            id=prod.id,
            name=public_product_name(prod),  # MEH-2572
            description=public_product_description(prod),
            producer_id=prod.producer_id,
            producer_name=prod.producer.name if prod.producer else "",
            producer_slug=prod.producer.slug if prod.producer else None,
            in_stock=is_in_stock(prod),
        )
        for prod in rows
    ]


def _matching_cities(
    db: Session, q_clean: str, tokens: list[str], limit: int
) -> dict[str, int]:
    """Towns of live businesses and the towns they deliver to, each with its
    rank (_city_rank). Ranked before the limit: «רמלה» is also inside
    five other towns' names once its ending is dropped, and used to be cut."""
    found: dict[str, int] = {}
    for column, delivered in ((Producer.city, False), (DeliveryArea.city, True)):
        rank = _city_rank(q_clean, column).label("rank")
        towns = db.query(column, rank)
        if delivered:
            towns = towns.join(Producer, Producer.id == DeliveryArea.producer_id)
        rows = (
            towns.filter(is_business())  # MEH-2459, MEH-4900
            .filter(_names_city(q_clean, tokens, column))
            .distinct()
            .order_by(rank, column)
            .limit(limit)
            .all()
        )
        found.update({name: place for name, place in rows if name})
    return found


def _search_once(
    db: Session, q_clean: str, limit: int, with_offers: bool = False
) -> SearchOut:
    """The five grouped sub-queries for one cleaned query string."""
    # MEH-1664 — tokenise once; every sub-query below AND-s the same per-token
    # conditions over its own column set. q_clean stays the raw cleaned query
    # so the relevance boosts keep comparing against what the user typed.
    tokens = tokenize(q_clean)
    # MEH-4095 — the query read as product words + city / delivery / pickup.
    parsed = parse_query(q_clean)
    text_tokens = parsed.text_words

    # -------- Producers (approved only) --------
    # MEH-4095: the same match as /producers?q= (natural_search →
    # producer_listing._token_search_filter): name, description, tagline,
    # city, categories, products and delivery cities. Before, this group only
    # read name + description + tagline, so «עוגות יום הולדת» showed nothing
    # here and 2 businesses on the results page.
    # MEH-4366: the query lives in search_service, the one search seam.
    producer_rows = dropdown_producers(db, q_clean, limit)
    producers = _producer_hits(producer_rows)

    # -------- Products (producer catalog) --------
    # MEH-4095 / MEH-4342: the query lives in services/product_search.py,
    # shared with GET /search/products (the results page's product cards).
    product_rows = matching_products(db, parsed, q_clean, limit)
    products = _product_hits(product_rows)

    # -------- Cities (distinct over approved producers + delivery areas) --------
    towns = _matching_cities(db, q_clean, tokens, limit)
    # MEH-4095: a city named inside a longer query («שמן זית אשדוד»), offered
    # only next to real hits. DO NOT add it unconditionally: _is_empty counts
    # cities, so a lone city hit would stop the word-dropping fallback for
    # exactly the queries it exists for.
    if parsed.city and (producers or products):
        towns[parsed.city] = _TYPED_TOWN
    cities = sorted(towns, key=lambda name: (towns[name], name))[:limit]

    # -------- Categories --------
    category_rows = (
        db.query(Category)
        .filter(*_category_conditions(text_tokens or tokens))
        .order_by(Category.name.asc())
        .limit(limit)
        .all()
    )
    # MEH-2139: `slug` is passed EXPLICITLY. `CategoryOut` gets it for free —
    # it is a `response_model` populated from the ORM object — but this hit is
    # hand-built with keyword arguments, so a field omitted here serializes as
    # `null` forever and nothing fails. That is the exact divergence the
    # docstring on `CategoryHit` warns about, and this line is where it happened
    # (found by the CI reviewer on PR #3052; `test_search_category_hit_carries_slug`
    # is the guard that makes it fail loudly next time).
    categories = [
        CategoryHit(id=c.id, name=c.name, slug=c.slug, emoji=c.emoji)
        for c in category_rows
    ]

    return SearchOut(
        producers=producers,
        products=products,
        cities=cities,
        categories=categories,
        # Events, experiences, open group buys and bags (Sapir 22/12/2026).
        offers=matching_offers(db, tokens, limit) if with_offers else [],
    )
