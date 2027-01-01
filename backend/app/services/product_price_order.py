# guard-ok: not yet in [tool.mypy].files: backend/pyproject.toml is edit-denied for agent sessions (MEH-442); `mypy --strict` passes on this file (30/12/2026). Add the line, then drop this one.
"""
Module:   product_price_order
Purpose:  The one price a product is sorted and filtered by, as SQL, so the
          database orders every match of a search and only the few rows of the
          page are read.
Rules:    The lowest price the page shows: a running sale, else the cheapest
          size in stock (all of them when none is), else the product's own; a
          price for 100 grams counts for the kilo; zero is no price.
Does NOT: price an order or show a sale: services/product_sale.py owns those
          rules and this is the same answer in SQL. DO NOT change one alone:
          tests/test_product_price_order.py compares the two.
Touches:  No side effects.
Related:  frontend/lib/product-price-order.js (the browser's twin, over one
          shop); tests/fixtures/product_compare_price_cases.json (read by both)
History:  MEH-4467 (creation, Sapir 30/12/2026)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import Integer, and_, case, cast, func, or_, select

from app.models.catalog import Product, ProductVariant
from app.utils.money import AGOROT_PER_SHEKEL

_HUNDRED_GRAMS_IN_KILO = 10


def _over_shown_sizes(price: Any) -> Any:
    """The lowest `price` over the sizes in stock, or over all of them when
    none is. NULL for a product with no sizes."""
    return (
        select(
            case(
                (
                    func.bool_or(ProductVariant.in_stock),
                    func.min(price).filter(ProductVariant.in_stock),
                ),
                else_=func.min(price),
            )
        )
        .where(ProductVariant.product_id == Product.id)
        .correlate(Product)
        .scalar_subquery()
    )


def _a_size(*conditions: Any) -> Any:
    return (
        select(ProductVariant.id)
        .where(ProductVariant.product_id == Product.id, *conditions)
        .correlate(Product)
        .exists()
    )


def compare_agorot_sql(now: datetime) -> Any:
    """The price in agorot, or NULL when the product has none."""
    own = cast(Product.price_min * AGOROT_PER_SHEKEL, Integer)
    # The product's own price when it is one exact number (own_agorot).
    exact = case(
        (or_(Product.price_max.is_(None), Product.price_max == Product.price_min), own)
    )
    size_price = ProductVariant.price_agorot
    priced_by_size = _a_size(size_price.isnot(None))
    running = and_(Product.sale_started_at <= now, Product.sale_ends_at > now)
    percent_runs = and_(
        running,
        Product.sale_percent.isnot(None),
        priced_by_size,
        or_(exact.isnot(None), ~_a_size(size_price.is_(None))),
    )
    price_sale_runs = and_(
        running,
        Product.sale_percent.is_(None),
        Product.sale_price_agorot < exact,
        ~priced_by_size,
    )
    # after_percent(): down to a whole 10 agorot; both sides are integers.
    after_percent = (
        _over_shown_sizes(func.coalesce(size_price, exact))
        * (100 - Product.sale_percent)
    ).op("/")(1000) * 10
    regular = case(
        (_a_size(), _over_shown_sizes(func.nullif(func.coalesce(size_price, own), 0))),
        else_=own,
    )
    shown = case(
        (percent_runs, after_percent),
        (price_sale_runs, Product.sale_price_agorot),
        else_=regular,
    )
    per_kilo = case((Product.price_unit == "100g", _HUNDRED_GRAMS_IN_KILO), else_=1)
    return func.nullif(shown, 0) * per_kilo
