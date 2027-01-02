# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   product_prices
Purpose:  What a product's own row says about its price now: by size or not, the running sale, the price for a quantity and the add-ons of a dish. The model answers from here.
Touches:  nothing. Reads the product with its sizes and add-ons.
Does NOT: open or end a sale or a deal, check an owner's price or price an order (services/product_sale.py, product_multi_buy.py, product_variants.py, product_options.py).
Related:  backend/app/services/product_variants.py (reads it)
History:  MEH-4467 (moved out of product_variants.py, text unchanged)
"""

from app.models.catalog import Product, ProductVariant
from datetime import datetime, timedelta
from typing import Any
from app.utils.clock import utc_now
from app.utils.money import agorot_from_shekels
from app.models.product_orders import WEIGHED_PRICE_UNITS
from app.models.catalog import ProductOptionGroup


def variants_of(product: Product) -> list[ProductVariant]:
    return list(product.variants or [])


def priced_by_size(product: Product) -> bool:
    """At least one size has a price of its own."""
    return any(v.price_agorot is not None for v in variants_of(product))


REGULAR_DAYS = 30


def own_agorot(product: Product) -> int | None:
    """The product's own price when it is one exact number, sizes aside."""
    if product.price_min is None:
        return None
    low = agorot_from_shekels(product.price_min)  # type: ignore[arg-type]
    if product.price_max is not None and agorot_from_shekels(product.price_max) != low:  # type: ignore[arg-type]
        return None
    return low


def regular_agorot(product: Product) -> int | None:
    """The one regular price of the product, or None when it has none, a
    range, or a size priced on its own (`size_prices` has those)."""
    if priced_by_size(product):
        return None
    return own_agorot(product)


def size_prices(product: Product) -> dict[Any, int] | None:
    """The exact regular price of each size, by size id, when at least one has
    a price of its own; None otherwise, or when a size has no exact price."""
    if not priced_by_size(product):
        return None
    own = own_agorot(product)
    prices: dict[Any, int] = {}
    for variant in variants_of(product):
        price = own if variant.price_agorot is None else int(variant.price_agorot)
        if price is None:
            return None
        prices[variant.id] = price
    return prices


def after_percent(agorot: int, percent: int) -> int:
    """A price after the percent, down to a whole 10 agorot, so the buyer
    never gets less than the percent that is written."""
    return agorot * (100 - percent) // 1000 * 10


def sale_running(product: Product, now: datetime | None = None) -> bool:
    """A sale runs now: a price or a percent, started, not ended, and still
    below the regular price (a stale row never charges more or shows a false
    «במקום»)."""
    now = now or utc_now()
    if product.sale_ends_at is None or product.sale_ends_at <= now:
        return False
    if product.sale_started_at is None or product.sale_started_at > now:
        return False
    if product.sale_percent is not None:
        return size_prices(product) is not None
    if product.sale_price_agorot is None:
        return False
    regular = regular_agorot(product)
    return regular is not None and int(product.sale_price_agorot) < regular


def percent_now(product: Product, now: datetime | None = None) -> int | None:
    """The percent off every size while such a sale runs, else None."""
    if product.sale_percent is None or not sale_running(product, now):
        return None
    return int(product.sale_percent)


def sizes_now(product: Product, now: datetime | None = None) -> dict[Any, int] | None:
    """The price of each size, by size id, while a percent sale runs."""
    percent, prices = percent_now(product, now), size_prices(product)
    if percent is None or prices is None:
        return None
    return {size: after_percent(price, percent) for size, price in prices.items()}


def regular_since(product: Product) -> datetime | None:
    """Since when the regular price has stood with no sale on it. An unknown
    change date (rows from before this column) reads as the last edit."""
    since = product.price_changed_at or product.updated_at or product.created_at
    if product.sale_ends_at is not None and (
        since is None or product.sale_ends_at > since
    ):
        since = product.sale_ends_at
    return since  # type: ignore[return-value]


def opens_at(product: Product) -> datetime | None:
    """The first moment a new sale may open, or None when it may open now
    (or the product cannot have one: regular_agorot says)."""
    since = regular_since(product)
    if since is None:
        return None
    ready = since + timedelta(days=REGULAR_DAYS)
    return ready if ready > utc_now() else None


def public_sale(product: Product, now: datetime | None = None) -> dict[str, Any] | None:
    """What the page shows while a sale runs: the price, the prior price and
    the end. None otherwise. With a percent off the sizes it carries both
    prices of each size, and as its own those of the cheapest one in stock."""
    if not sale_running(product, now):
        return None
    after, regular = sizes_now(product, now), size_prices(product)
    if after is not None and regular is not None:
        sizes = variants_of(product)
        shown = min(
            [s for s in sizes if s.in_stock] or sizes, key=lambda s: after[s.id]
        )
        return {
            "price_agorot": after[shown.id],
            "regular_agorot": regular[shown.id],
            "ends_at": product.sale_ends_at,
            "percent": int(product.sale_percent),
            "sizes": [
                {
                    "id": size.id,
                    "price_agorot": after[size.id],
                    "regular_agorot": regular[size.id],
                }
                for size in sizes
            ],
        }
    return {
        "price_agorot": int(product.sale_price_agorot),
        "regular_agorot": regular_agorot(product),
        "ends_at": product.sale_ends_at,
    }


def unit_agorot(product: Product) -> int | None:
    """The one price of one unit, or None when the product cannot have a deal."""
    if product.price_unit in WEIGHED_PRICE_UNITS:
        return None
    return regular_agorot(product)


def unit_prices(product: Product) -> dict[Any, int] | None:
    """The exact price of one unit of each size, by size id (None = a product
    without sizes), or None when the product is weighed or a size it sells has
    no exact price."""
    if product.price_unit in WEIGHED_PRICE_UNITS:
        return None
    if priced_by_size(product):
        return size_prices(product)
    own = own_agorot(product)
    if own is None:
        return None
    return {v.id: own for v in variants_of(product)} or {None: own}


def deal_of(product: Product, now: datetime | None = None) -> tuple[int, int] | None:
    """(how many, the price of the set) while the deal applies, else None."""
    qty, price = product.multi_buy_qty, product.multi_buy_price_agorot
    if qty is None or price is None or sale_running(product, now):
        return None
    unit = unit_agorot(product)
    if unit is None or int(price) >= int(qty) * unit:
        return None  # the regular price changed under it: no saving, no deal
    return int(qty), int(price)


def public_deal(product: Product, now: datetime | None = None) -> dict[str, int] | None:
    """What the page and the agents show: «{qty} ב-{price}»."""
    deal = deal_of(product, now)
    if deal is None:
        return None
    return {"qty": deal[0], "price_agorot": deal[1]}


def public_steps(
    product: Product, now: datetime | None = None
) -> list[dict[str, int]] | None:
    """The percent steps while they apply, lowest quantity first, else None."""
    steps: Any = product.qty_discounts
    if not steps or sale_running(product, now) or unit_prices(product) is None:
        return None
    return [
        {"min_qty": int(step["min_qty"]), "percent": int(step["percent"])}
        for step in steps
    ]


def _options(group: ProductOptionGroup) -> list[dict[str, Any]]:
    return list(group.options or [])


def _picked_in_advance(option: dict[str, Any]) -> bool:
    """Only a free option (MEH-4467). A paid one ticked before that rule reads
    as not ticked everywhere: the dish, the owner's form, an AI assistant."""
    paid = option.get("price_agorot") or any((option.get("size_prices") or {}).values())
    return bool(option.get("is_default")) and not paid


def group_dict(group: ProductOptionGroup) -> dict[str, Any]:
    """A group as a dish shows it."""
    return {
        "id": str(group.id),
        "name": group.name,
        "min_select": int(group.min_select),
        "max_select": int(group.max_select),
        "max_per_option": int(group.max_per_option),
        "options": [
            {
                "id": o["id"],
                "name": o["name"],
                "price_agorot": int(o.get("price_agorot", 0)),
                "in_stock": bool(o.get("in_stock", True)),
                "is_default": _picked_in_advance(o),
                "size_prices": dict(o.get("size_prices") or {}),
            }
            for o in _options(group)
        ],
    }


def dish_groups(product: Product) -> list[dict[str, Any]]:
    """The groups a dish uses, in its order."""
    return [group_dict(link.group) for link in product.option_links or [] if link.group]
