# guard-ok: not yet in [tool.mypy].files: backend/pyproject.toml is edit-denied for agent sessions (MEH-442); `mypy --strict` passes on this file (14/12/2026). Add the line, then drop this one.
"""
Module:   product_search
Purpose:  Find products by what the shopper typed, across every business:
          the product rows the hero dropdown reads, and the product cards the
          results page shows above the businesses («גבינת עיזים» → goat cheese
          from several businesses, each with «הוספה לעגלה» when it can be added
          as is). Also the products on the photos of a business's large card.
Touches:  products, producers, producer_order_settings (reads only).
Does NOT: search businesses (services/search_service.py) or read the query's
          words (services/natural_search.py). Does not save a cart: the
          browser keeps one per business (frontend lib/order-cart-saved.js).
Related:  routers/search.py (GET /search, GET /search/products,
          GET /search/card-products),
          services/product_order_menu.py (menu_product_clause,
          attach_takes_site_orders_list: the same "can be ordered" answer
          as the business page).
History:  14/12/2026 (creation: product results in search, Sapir's buying-gaps
          list; the product sub-query moved here from routers/search.py);
          28/12/2026 card_photo_products (Sapir: name and price on the photos) ·
          02/01/2027 its `city`, and who sells each product (the swipe cards of
          «הפתיעו אותי», Sapir).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import and_, func, not_, or_, select, true
from sqlalchemy.orm import Query, Session, joinedload, lazyload, selectinload

from app.models import Producer, Product, ProductVariant
from app.models.product_orders import WEIGHED_PRICE_UNITS
from app.services import (
    product_options,
    product_variants,
)
from app.services.kashrut_claim_words import public_product_name  # MEH-2572
from app.models import product_prices
from app.services.listing_delivery_filters import _near_city_condition
from app.services.natural_search import (
    TAG_KINDS,
    Group,
    ParsedQuery,
    filter_condition,
    free_of_words,
    product_free_of,
    product_tag_condition,
)
from app.services.producer_listing import is_business
from app.services.product_order_menu import attach_takes_site_orders_list
from app.services.product_price_order import compare_agorot_sql
from app.utils.clock import utc_now
from app.utils.hebrew_search import token_patterns
from app.utils.money import AGOROT_PER_SHEKEL
from app.utils.sql import LIKE_ESCAPE

# A results page shows a few products, not a catalogue: the magazine feel
# (Sapir's buying-gaps list) and no infinite product grid.
CARDS_MAX = 8
# At most this many cards from one business, so «גבינת עיזים» shows several
# businesses' cheese before a second page of one business's menu.
PER_BUSINESS = 2
# The large card turns between three photos: the business's own, then these.
CARD_PRODUCTS = 2
# How many of a business's products are read to find those two: one with all
# its sizes sold out is known only once they are read, and a shop can have a hundred.
CARD_CANDIDATES = 10
# Rows read before the per-business cap thins them.
_READ_FACTOR = 4


class ProductSort(StrEnum):
    """How the results page orders its product cards."""

    best_match = "best_match"
    price_asc = "price_asc"
    price_desc = "price_desc"


def token_conditions(tokens: list[str], columns: list[Any]) -> list[Any]:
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


def _product_tag_filter(group: Group) -> Any:
    """MEH-4342 — a diet / allergen-free word on a product hit: the product
    carries the tag, OR its name / description says so (the claim «ללא X»
    written together, MEH-4467; the word itself for vegan / vegetarian)."""
    if free_of_words(group) is not None:
        return product_free_of(group)
    columns = [Product.name, Product.description]
    text = and_(*token_conditions(list(group.words), columns))
    if group.alt:
        text = or_(text, and_(*token_conditions(list(group.alt), columns)))
    tag = product_tag_condition(group)
    return text if tag is None else or_(tag, text)


def _product_matches_query(db: Session, parsed: ParsedQuery) -> Query[Product] | None:
    """Public products whose name or description holds the product words, or
    None when the search has no word about a product.

    MEH-4095: the city / delivery words filter the business («שמן זית אשדוד»
    → olive oil from a business in or delivering to Ashdod). No product words
    and no diet / allergen word (MEH-4342) → None.
    The business ids come from a derived table, not a plain IN (SELECT …): the
    condition carries EXISTS subqueries on Product, which a subquery inside a
    query FROM Product would auto-correlate away (SQLAlchemy "returned no FROM
    clauses"). A derived table never correlates.
    """
    tag_filters = [_product_tag_filter(g) for g in parsed.groups if g.kind in TAG_KINDS]
    if not (parsed.text_words or tag_filters):
        return None
    business_cond = filter_condition(db, parsed)
    business_ids = (
        db.query(Producer.id).filter(is_business(), business_cond).subquery()
        if business_cond is not None
        else None
    )
    query = (
        db.query(Product)
        .join(Producer, Producer.id == Product.producer_id)
        .filter(is_business())  # MEH-2459
        # Not a draft (MEH-2312), not hidden (MEH-3926), season not over.
        .filter(Product.on_public_page())
        .filter(
            *token_conditions(
                list(parsed.text_words), [Product.name, Product.description]
            )
        )
        .filter(*tag_filters)
    )
    if business_ids is not None:
        query = query.filter(Product.producer_id.in_(select(business_ids.c.id)))
    return query


def _best_match_order(parsed: ParsedQuery, q_clean: str) -> list[Any]:
    """Exact name first, then products whose NAME holds every word, then the
    ones that match only in the description: on 14/12 «גבינה» on production
    put picnic boxes («…ארבעה מאפי גבינה…» in the description) beside cheeses.
    With no product words (a diet word alone) there is no name rule: a
    constant sort key renders as `ORDER BY false`, which PostgreSQL rejects
    («non-integer constant in ORDER BY»); SQLite accepts it."""
    order: list[Any] = [Product.name != q_clean]
    if parsed.text_words:
        order.append(
            not_(and_(*token_conditions(list(parsed.text_words), [Product.name])))
        )
    order.append(Product.name.asc())
    return order


# Read by is_in_stock / can_add_as_is: two queries, not two per hit.
_CARD_LOADS = (
    joinedload(Product.producer),
    selectinload(Product.variants),
    selectinload(Product.option_links),
)


def matching_products(
    db: Session, parsed: ParsedQuery, q_clean: str, limit: int
) -> list[Product]:
    """The first `limit` matches, the closest to the words first."""
    query = _product_matches_query(db, parsed)
    if query is None:
        return []
    order = _best_match_order(parsed, q_clean)
    return query.options(*_CARD_LOADS).order_by(*order).limit(limit).all()


def spread_over_businesses(rows: list[Product], limit: int) -> list[Product]:
    """Keep the order, at most PER_BUSINESS rows of one business, `limit` rows."""
    seen: Counter[Any] = Counter()
    out: list[Product] = []
    for row in rows:
        if seen[row.producer_id] >= PER_BUSINESS:
            continue
        seen[row.producer_id] += 1
        out.append(row)
        if len(out) == limit:
            break
    return out


@dataclass(frozen=True)
class PriceChoice:
    """The order a visitor asked for, and the ceiling in shekels."""

    sort: ProductSort = ProductSort.best_match
    up_to: int | None = None

    @property
    def asked(self) -> bool:
        return self.sort is not ProductSort.best_match or self.up_to is not None


def products_by_price(
    query: Query[Product],
    best_match: list[Any],
    choice: PriceChoice,
    limit: int,
    now: datetime,
) -> list[Product]:
    """The first `limit` rows up to the ceiling, in the order asked, at most
    PER_BUSINESS of one business. No price: last in both directions, and never
    under a ceiling. Equal prices stand by the best match.

    The database prices, orders and caps every match, so an extreme price is
    found wherever its name stands, and only the page's rows are read."""
    price = compare_agorot_sql(now)
    order = [*best_match, Product.id]
    if choice.sort is ProductSort.price_asc:
        order.insert(0, price.asc().nulls_last())
    elif choice.sort is ProductSort.price_desc:
        order.insert(0, price.desc().nulls_last())
    if choice.up_to is not None:
        query = query.filter(price <= choice.up_to * AGOROT_PER_SHEKEL)
    ranked = query.with_entities(
        Product.id,
        func.row_number().over(order_by=order).label("place"),
        func.row_number()
        .over(partition_by=Product.producer_id, order_by=order)
        .label("place_in_business"),
    ).subquery()
    return (
        query.session.query(Product)
        .options(*_CARD_LOADS)
        .join(ranked, ranked.c.id == Product.id)
        .filter(ranked.c.place_in_business <= PER_BUSINESS)
        .order_by(ranked.c.place)
        .limit(limit)
        .all()
    )


def mark_sold_out(shown: list[Any], rows: list[Product]) -> None:
    """Set `sold_out` on the page's products (ProductOut) of a business that
    takes orders on the site, by the rule of its order menu."""
    gone = {row.id for row in rows if not product_options.is_in_stock(row)}
    for product in shown:
        product.sold_out = product.id in gone


def can_add_as_is(product: Product, business_takes_orders: bool) -> bool:
    """Can one tap put this product in its business's cart?

    Only when the business takes site orders (the same answer as its page)
    and the product is on the menu, in stock, and needs no choice: no size,
    no option group, not sold by weight, one price (a range such as a cake
    «from 250» is settled with the business). Anything else opens the
    business page, where the buyer makes the choice. Alcohol is left to the
    page too: whether the business may sell it is a per-business licence.
    """
    return bool(
        business_takes_orders
        and product.is_orderable
        and product.price_min is not None
        and (product.price_max is None or product.price_max == product.price_min)
        and not product.contains_alcohol
        and product.price_unit not in WEIGHED_PRICE_UNITS
        and product_variants.has_stock(product)
        and not product_prices.variants_of(product)
        and not product_prices.dish_groups(product)
    )


def _card_rows(  # noqa: PLR0913 — the search, its order and one moment
    db: Session,
    parsed: ParsedQuery,
    q_clean: str,
    limit: int,
    by_price: PriceChoice,
    now: datetime,
) -> list[Product] | None:
    """The products of the cards; None when the words match no product."""
    if not by_price.asked:
        rows = matching_products(db, parsed, q_clean, limit * _READ_FACTOR)
        return spread_over_businesses(rows, limit) if rows else None
    query = _product_matches_query(db, parsed)
    if query is None:
        return None
    best_match = _best_match_order(parsed, q_clean)
    rows = products_by_price(query, best_match, by_price, limit, now)
    if not rows and query.first() is None:
        return None
    return rows


def product_cards(
    db: Session,
    parsed: ParsedQuery,
    q_clean: str,
    limit: int = CARDS_MAX,
    by_price: PriceChoice = PriceChoice(),
) -> list[dict[str, Any]] | None:
    """The product cards of the results page, spread over the businesses.
    None when no product matches the words at all; [] when some do, but none
    is priced up to `up_to`."""
    now = utc_now()  # one moment for the order, the sale and the deal
    rows = _card_rows(db, parsed, q_clean, limit, by_price, now)
    if rows is None:
        return None
    if not rows:
        return []
    producers = list({r.producer_id: r.producer for r in rows if r.producer}.values())
    attach_takes_site_orders_list(producers, db)
    takes = {p.id for p in producers if getattr(p, "takes_site_orders", False)}
    cards = []
    for product in rows:
        producer = product.producer
        cards.append(
            {
                "id": product.id,
                "name": public_product_name(product),  # MEH-2572
                "image_url": product.image_url,
                "price_min": product.price_min,
                "price_max": product.price_max,
                "price_unit": product.price_unit,
                "variants": product.variants,
                "min_order_qty": product.min_order_qty,
                "order_qty_step": product.order_qty_step,
                "producer_id": product.producer_id,
                "producer_name": producer.name if producer else "",
                "producer_slug": producer.slug if producer else None,
                "producer_city": producer.city if producer else None,
                "can_add": can_add_as_is(product, product.producer_id in takes),
                # A one-tap add is charged the sale price: the card shows it.
                "sale": product_prices.public_sale(product, now),
                # «3 ב-100»: the cart and the order apply it, so the card says it.
                "multi_buy": product_prices.public_deal(product, now),
                "qty_discounts": product_prices.public_steps(product, now),
                "in_stock": product_options.is_in_stock(product),
            }
        )
    return cards


def _has_price_to_show(product: Product) -> bool:
    """Its own price, or that of a size that can still be bought."""
    return bool(product.price_min) or any(
        v.in_stock and v.price_agorot is not None  # guard-ok: one size's own stock
        for v in product.variants
    )


def _photo_product(product: Product, now: datetime) -> dict[str, Any]:
    """A CardProductOut, with the name a customer may read (MEH-2572)."""
    return {
        "id": product.id,
        "name": public_product_name(product),
        "image_url": product.image_url,
        "contains_alcohol": product.contains_alcohol,
        "is_vegan": product.is_vegan,
        "is_vegetarian": product.is_vegetarian,
        "is_gluten_free": product.is_gluten_free,
        "is_lactose_free": product.is_lactose_free,
        "is_no_added_sugar": product.is_no_added_sugar,
        "allergens": product.allergens,
        "may_contain": product.may_contain,
        "no_allergens": bool(product.no_allergens),
        "price_min": product.price_min,  # guard-ok: the sale is beside it
        "price_max": product.price_max,  # guard-ok: the sale is beside it
        "price_unit": product.price_unit,
        "variants": product.variants,
        "sale": product_prices.public_sale(product, now),
    }


def card_photo_products(db: Session, city: str | None = None) -> list[dict[str, Any]]:
    """Up to CARD_PRODUCTS products of every live business, in the order the
    owner put them: only ones with a photo, a price and stock.

    One answer for the whole site, asked for once by a visitor who picked the
    large card, so the lists themselves carry no products. With `city`, only
    businesses in that town or delivering to it, as the map's city filter.
    """
    priced_variant = (
        select(ProductVariant.id)
        .where(
            ProductVariant.product_id == Product.id,
            ProductVariant.price_agorot.isnot(None),
        )
        .exists()
    )
    owners_order = Product.shop_order()
    ranked = (
        select(
            Product.id,
            func.row_number()
            .over(partition_by=Product.producer_id, order_by=owners_order)
            .label("place"),
        )
        .join(Producer, Producer.id == Product.producer_id)
        .filter(is_business())  # MEH-2459
        .filter(Product.is_draft.is_(False))  # MEH-2312
        .filter(Product.hidden_by_admin_at.is_(None))  # MEH-3926
        .filter(product_variants.has_stock_clause())
        .filter(Product.image_url.isnot(None), Product.image_url != "")
        .filter(or_(Product.price_min > 0, priced_variant))
        .filter(_near_city_condition(city) if city else true())
        .subquery()
    )
    rows = (
        db.query(Product)
        .options(
            selectinload(Product.variants),
            selectinload(Product.option_links),  # is_in_stock reads them
            lazyload(Product.source_producer),
        )
        .join(ranked, ranked.c.id == Product.id)
        .filter(ranked.c.place <= CARD_CANDIDATES)
        .order_by(Product.producer_id, *owners_order)
        .all()
    )
    chosen: dict[Any, list[Product]] = {}
    for row in rows:
        picked = chosen.setdefault(row.producer_id, [])
        if (
            len(picked) < CARD_PRODUCTS
            and product_options.is_in_stock(row)
            and _has_price_to_show(row)
        ):
            picked.append(row)
    sellers = (
        db.query(Producer.id, Producer.name, Producer.slug, Producer.city)
        .filter(Producer.id.in_([key for key, products in chosen.items() if products]))
        .all()
    )
    seller = {row.id: row for row in sellers}
    now = utc_now()  # one moment for every sale
    return [
        {
            "producer_id": producer_id,
            "producer_name": seller[producer_id].name,
            "producer_slug": seller[producer_id].slug,
            "producer_city": seller[producer_id].city,
            "products": [_photo_product(p, now) for p in products],
        }
        for producer_id, products in chosen.items()
        if products
    ]
