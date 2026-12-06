"""Smart-search endpoint for the hero autocomplete + /search results page (MEH-13).

Returns grouped matches across producers, producer-products, cities, and
categories — capped and rate-limited so the frontend can fire on every
keystroke without abuse.

Matching is plain ILIKE, fine at this scale (~hundreds of producers). pg_trgm
is installed since MEH-1665 and serves only the spelling correction of a
query that found nothing (services/spelling.py); exact matching is unchanged.

MEH-460 Pkg 3: Pydantic schemas live in app.schemas.schemas per ADR-006 R1.

MEH-1664: matching is per-token, not one literal substring — the shared
tokenisation + variant rules live in the helper imported below, and all four
sub-queries here share those semantics with /producers?q=.
"""

from functools import partial
from typing import Any

import structlog

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.services.producer_images import first_image  # MEH-3894
from app.services.producer_listing import is_business  # MEH-2459
from app.services.spelling import correct_query  # MEH-1665
from app.models import Category, DeliveryArea, Producer, Product
from app.rate_limit import limiter
from app.schemas.schemas import CategoryHit, ProducerHit, ProductHit, SearchOut
from app.services.natural_search import (
    TAG_KINDS,
    Group,
    fallback_queries,
    filter_condition,
    parse_query,
    product_tag_condition,
    search_condition,
)
from app.utils.hebrew_search import token_patterns, tokenize
from app.utils.sql import LIKE_ESCAPE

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


def _token_conditions(tokens: list[str], columns: list[Any]) -> list[Any]:
    """One condition per token: OR over (variant x column). AND-ed by .filter().

    Every pattern is escape_like-escaped by token_patterns; escape=LIKE_ESCAPE
    here is the other half of that contract (MEH-1176).
    """
    return [
        or_(
            *[
                column.ilike(pattern, escape=LIKE_ESCAPE)
                for pattern in token_patterns(token)
                for column in columns
            ]
        )
        for token in tokens
    ]


@router.get("/search", response_model=SearchOut)
@limiter.limit("60/minute")
def smart_search(
    request: Request,
    q: str = Query("", max_length=200),
    limit: int = Query(8, ge=1, le=20),
    # MEH-3415: «לחפש בכל זאת» — the client asks for the query exactly as
    # typed, with no keyboard-layout re-read.
    as_typed: bool = Query(False),
    db: Session = Depends(get_db),
) -> SearchOut:
    q_clean = (q or "").strip()
    if not q_clean:
        return _empty()
    result = _search_once(db, q_clean, limit)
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
            corrected = _search_once(db, alternative, limit)
            if not _is_empty(corrected):
                corrected.corrected_query = alternative
                return corrected
    return result


def _is_empty(result: SearchOut) -> bool:
    return not (
        result.producers or result.products or result.cities or result.categories
    )


def _product_tag_filter(group: Group) -> Any:
    """MEH-4342 — a diet / allergen-free word on a product hit: the product
    carries the tag, OR its name / description says the words."""
    columns = [Product.name, Product.description]
    text = and_(*_token_conditions(list(group.words), columns))
    if group.alt:
        text = or_(text, and_(*_token_conditions(list(group.alt), columns)))
    tag = product_tag_condition(group)
    return text if tag is None else or_(tag, text)


def _search_once(db: Session, q_clean: str, limit: int) -> SearchOut:
    """The four grouped sub-queries for one cleaned query string."""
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
    producer_cond = search_condition(db, q_clean)
    producer_rows = (
        db.query(Producer)
        .filter(is_business())  # MEH-2459
        .filter(*([producer_cond] if producer_cond is not None else []))
        # Exact-name match first, then alphabetically. SQLite doesn't
        # support nullslast everywhere, so we use a simple CASE.
        .order_by((Producer.name != q_clean), Producer.name.asc())
        .limit(limit)
        .all()
    )
    producers = [
        ProducerHit(
            id=p.id,
            name=p.name,
            slug=p.slug,
            city=p.city,
            avg_rating=float(p.avg_rating or 0),
            reviews_count=int(p.reviews_count or 0),
            image=first_image(p.images),  # MEH-3894
        )
        for p in producer_rows
    ]

    # -------- Products (producer catalog) --------
    # MEH-4095: the product words match the product; the city / delivery
    # words filter its business («שמן זית אשדוד» → olive oil from a business
    # in or delivering to Ashdod). No product words and no diet / allergen
    # word (MEH-4342) → no product hits.
    # The ids come from a derived table, not a plain IN (SELECT …): the
    # condition carries EXISTS subqueries on Product, which a subquery inside
    # a query FROM Product would auto-correlate away (SQLAlchemy "returned no
    # FROM clauses"). A derived table never correlates, and the id list stays
    # in the database instead of being read into Python.
    # MEH-4342: a diet / allergen word («עוגה טבעונית», «ללא גלוטן») is read
    # on the product row itself, so «טבעוני» alone still lists vegan products.
    tag_filters = [_product_tag_filter(g) for g in parsed.groups if g.kind in TAG_KINDS]
    wants_products = bool(text_tokens or tag_filters)
    business_cond = filter_condition(db, parsed)
    business_ids = (
        db.query(Producer.id).filter(is_business(), business_cond).subquery()
        if business_cond is not None and wants_products
        else None
    )
    product_rows = (
        (
            db.query(Product)
            .options(joinedload(Product.producer))
            .join(Producer, Producer.id == Product.producer_id)
            .filter(is_business())  # MEH-2459
            .filter(Product.is_draft.is_(False))  # MEH-2312: drafts are not public
            .filter(
                *_token_conditions(text_tokens, [Product.name, Product.description])
            )
            .filter(*tag_filters)
            .filter(
                *(
                    [Product.producer_id.in_(select(business_ids.c.id))]
                    if business_ids is not None
                    else []
                )
            )
            .order_by((Product.name != q_clean), Product.name.asc())
            .limit(limit)
            .all()
        )
        if wants_products
        else []
    )
    products = [
        ProductHit(
            id=prod.id,
            name=prod.name,
            description=prod.description,
            producer_id=prod.producer_id,
            producer_name=prod.producer.name if prod.producer else "",
            producer_slug=prod.producer.slug if prod.producer else None,
        )
        for prod in product_rows
    ]

    # -------- Cities (distinct over approved producers + delivery areas) --------
    city_rows = (
        db.query(Producer.city)
        .filter(is_business())  # MEH-2459
        .filter(*_token_conditions(tokens, [Producer.city]))
        .distinct()
        .limit(limit)
        .all()
    )
    delivery_city_rows = (
        db.query(DeliveryArea.city)
        .filter(*_token_conditions(tokens, [DeliveryArea.city]))
        .distinct()
        .limit(limit)
        .all()
    )
    cities_set = {row[0] for row in city_rows if row[0]} | {
        row[0] for row in delivery_city_rows if row[0]
    }
    # MEH-4095: a city named inside a longer query («שמן זית אשדוד»), offered
    # only next to real hits. DO NOT add it unconditionally: _is_empty counts
    # cities, so a lone city hit would stop the word-dropping fallback for
    # exactly the queries it exists for.
    if parsed.city and (producers or products):
        cities_set.add(parsed.city)
    cities = sorted(cities_set)[:limit]

    # -------- Categories --------
    category_rows = (
        db.query(Category)
        .filter(*_token_conditions(text_tokens or tokens, [Category.name]))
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
    )
