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
          28/12/2026 card_photo_products (Sapir: name and price on the photos).
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import and_, func, not_, or_, select
from sqlalchemy.orm import Session, joinedload, lazyload, selectinload

from app.models import Producer, Product, ProductVariant
from app.models.product_orders import WEIGHED_PRICE_UNITS
from app.services import (
    product_multi_buy,
    product_options,
    product_sale,
    product_variants,
)
from app.services.natural_search import (
    TAG_KINDS,
    Group,
    ParsedQuery,
    filter_condition,
    product_tag_condition,
)
from app.services.producer_listing import is_business
from app.services.product_order_menu import attach_takes_site_orders_list
from app.utils.clock import utc_now
from app.utils.hebrew_search import token_patterns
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
# An order by price is over every match, not the first few; this many at most.
_SORT_READ_MAX = 500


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
    carries the tag, OR its name / description says the words."""
    columns = [Product.name, Product.description]
    text = and_(*token_conditions(list(group.words), columns))
    if group.alt:
        text = or_(text, and_(*token_conditions(list(group.alt), columns)))
    tag = product_tag_condition(group)
    return text if tag is None else or_(tag, text)


def matching_products(
    db: Session, parsed: ParsedQuery, q_clean: str, limit: int
) -> list[Product]:
    """Public products whose name or description holds the product words.

    MEH-4095: the city / delivery words filter the business («שמן זית אשדוד»
    → olive oil from a business in or delivering to Ashdod). No product words
    and no diet / allergen word (MEH-4342) → no products.
    The business ids come from a derived table, not a plain IN (SELECT …): the
    condition carries EXISTS subqueries on Product, which a subquery inside a
    query FROM Product would auto-correlate away (SQLAlchemy "returned no FROM
    clauses"). A derived table never correlates.
    """
    tag_filters = [_product_tag_filter(g) for g in parsed.groups if g.kind in TAG_KINDS]
    if not (parsed.text_words or tag_filters):
        return []
    business_cond = filter_condition(db, parsed)
    business_ids = (
        db.query(Producer.id).filter(is_business(), business_cond).subquery()
        if business_cond is not None
        else None
    )
    query = (
        db.query(Product)
        .options(
            joinedload(Product.producer),
            # Read by is_in_stock / can_add_as_is: two queries, not two per hit.
            selectinload(Product.variants),
            selectinload(Product.option_links),
        )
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
    # Exact name first, then products whose NAME holds every word, then the
    # ones that match only in the description: on 14/12 «גבינה» on production
    # put picnic boxes («…ארבעה מאפי גבינה…» in the description) beside cheeses.
    # With no product words (a diet word alone) there is no name rule: a
    # constant sort key renders as `ORDER BY false`, which PostgreSQL rejects
    # («non-integer constant in ORDER BY»); SQLite accepts it.
    order: list[Any] = [Product.name != q_clean]
    if parsed.text_words:
        order.append(
            not_(and_(*token_conditions(list(parsed.text_words), [Product.name])))
        )
    order.append(Product.name.asc())
    return query.order_by(*order).limit(limit).all()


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


def by_price(
    rows: list[Product], sort: ProductSort, up_to: int | None, now: datetime
) -> list[Product]:
    """The rows up to `up_to` shekels, in the order asked. No price: last in
    both directions, and never under a ceiling. Equal prices keep their order."""
    priced = [(row, product_sale.compare_agorot(row, now)) for row in rows]
    if up_to is not None:
        priced = [(r, p) for r, p in priced if p is not None and p <= up_to * 100]
    if sort is not ProductSort.best_match:
        way = 1 if sort is ProductSort.price_asc else -1
        priced.sort(key=lambda pair: (pair[1] is None, way * (pair[1] or 0)))
    return [row for row, _ in priced]


def is_in_stock(product: Product) -> bool:
    """False = «אזל»: the rule of the business page's order menu
    (services/product_order_menu_view.py)."""
    return product_variants.has_stock(product) and product_options.orderable(product)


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
        and not product_variants.variants_of(product)
        and not product_options.dish_groups(product)
    )


def product_cards(  # noqa: PLR0913 — the search and its order, the last two by name
    db: Session,
    parsed: ParsedQuery,
    q_clean: str,
    limit: int = CARDS_MAX,
    *,
    sort: ProductSort = ProductSort.best_match,
    up_to: int | None = None,
) -> list[dict[str, Any]] | None:
    """The product cards of the results page, spread over the businesses.
    None when no product matches the words at all; [] when some do, but none
    is priced up to `up_to`."""
    now = utc_now()  # one moment for the order, the sale and the deal
    by_the_price = sort is not ProductSort.best_match or up_to is not None
    read = _SORT_READ_MAX if by_the_price else limit * _READ_FACTOR
    rows = matching_products(db, parsed, q_clean, read)
    if not rows:
        return None
    if by_the_price:
        rows = by_price(rows, sort, up_to, now)
    rows = spread_over_businesses(rows, limit)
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
                "name": product.name,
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
                "sale": product_sale.public_sale(product, now),
                # «3 ב-100»: the cart and the order apply it, so the card says it.
                "multi_buy": product_multi_buy.public_deal(product, now),
                "qty_discounts": product_multi_buy.public_steps(product, now),
                "in_stock": is_in_stock(product),
            }
        )
    return cards


def _has_price_to_show(product: Product) -> bool:
    """Its own price, or that of a size that can still be bought."""
    return bool(product.price_min) or any(
        v.in_stock and v.price_agorot is not None for v in product.variants
    )


def card_photo_products(db: Session) -> list[dict[str, Any]]:
    """Up to CARD_PRODUCTS products of every live business, in the order the
    owner put them: only ones with a photo, a price and stock.

    One answer for the whole site, asked for once by a visitor who picked the
    large card, so the lists themselves carry no products.
    """
    priced_variant = (
        select(ProductVariant.id)
        .where(
            ProductVariant.product_id == Product.id,
            ProductVariant.price_agorot.isnot(None),
        )
        .exists()
    )
    owners_order = (
        Product.position.is_(None),
        Product.position,
        Product.created_at,
        Product.id,
    )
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
        .filter(Product.in_stock.is_(True))
        .filter(Product.image_url.isnot(None), Product.image_url != "")
        .filter(or_(Product.price_min > 0, priced_variant))
        .subquery()
    )
    rows = (
        db.query(Product)
        .options(
            selectinload(Product.variants),
            lazyload(Product.option_links),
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
            and product_variants.has_stock(row)
            and _has_price_to_show(row)
        ):
            picked.append(row)
    return [
        {"producer_id": producer_id, "products": products}
        for producer_id, products in chosen.items()
        if products
    ]
