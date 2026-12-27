"""
Module:   product_multi_buy
Purpose:  «3 ב-100»: a product the business sells N for a set price. Which
          products may have a deal, how much an order line saves, and the one
          sum of a line that every total reads.
Touches:  products.multi_buy_qty / multi_buy_price_agorot (read and set),
          product_order_items.discount_agorot (set on new lines).
Does NOT: run the route (routers/product_multi_buy.py), show the deal
          (ProductPrice.jsx, lib/order-cart.js), or price a sale
          (product_sale.py; the two never run on one product together).
Related:  product_order_create.py::order_lines (applies it to a new order),
          product_sale.py::regular_agorot (the same one-price rule).
History:  Sapir 26/12/2026 approved «3 ב-100» (Shopify ideas, item 4).

The rules:

1. One fixed price per item, like a sale: no range, no size with its own
   price, and an item counted in units (not per kg), so «3» means three of
   the same thing.
2. The set costs less than N at the regular price, or it is no deal.
3. The quantity counts over every line of the product in one order (two
   lines that differ in an option count together); each full set is charged
   the deal price, the rest the unit price. An option's extra price is charged
   per unit as before.
4. Not while a sale runs on the product: one price cut at a time. The deal
   stays set and applies again when the sale ends.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from typing import Any, Iterable

from app.models.catalog import Product
from app.models.product_orders import WEIGHED_PRICE_UNITS
from app.services import product_sale

MIN_QTY = 2
MAX_QTY = 20

NOT_ELIGIBLE_DETAIL = (
    "אפשר לתת מחיר לכמות רק למוצר עם מחיר אחד קבוע ליחידה, בלי מחיר נפרד לכל גודל"
)
NOT_LOWER_DETAIL = "המחיר לכמות צריך להיות נמוך מהמחיר הרגיל של אותה כמות"


class DealRefused(Exception):
    """The deal cannot be set; `detail` is the Hebrew reason."""

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


def unit_agorot(product: Product) -> int | None:
    """The one price of one unit, or None when the product cannot have a deal."""
    if product.price_unit in WEIGHED_PRICE_UNITS:
        return None
    return product_sale.regular_agorot(product)


def deal_of(product: Product, now: datetime | None = None) -> tuple[int, int] | None:
    """(how many, the price of the set) while the deal applies, else None."""
    qty, price = product.multi_buy_qty, product.multi_buy_price_agorot
    if qty is None or price is None or product_sale.sale_running(product, now):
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


def set_deal(product: Product, qty: int, price_agorot: int) -> None:
    """Set or change the deal. The schema already holds qty to 2..20."""
    unit = unit_agorot(product)
    if unit is None:
        raise DealRefused(NOT_ELIGIBLE_DETAIL)
    if not 0 < price_agorot < qty * unit:
        raise DealRefused(NOT_LOWER_DETAIL)
    product.multi_buy_qty = qty  # type: ignore[assignment]
    product.multi_buy_price_agorot = price_agorot  # type: ignore[assignment]


def end_deal(product: Product) -> None:
    product.multi_buy_qty = None  # type: ignore[assignment]
    product.multi_buy_price_agorot = None  # type: ignore[assignment]


def saving_agorot(deal: tuple[int, int], unit: int, total_qty: int) -> int:
    """What N-for-X takes off `total_qty` units at `unit` each."""
    qty, price = deal
    return (total_qty // qty) * (qty * unit - price)


def apply(
    lines: Iterable[Any], products: dict[Any, Product], now: datetime | None = None
) -> None:
    """Set discount_agorot on new order lines (rule 3).

    `now` is the moment the lines were priced at: with a clock of its own, a
    sale ending in between would give the sale price and the deal together.

    The saving of a product is spread over its lines in the buyer's order,
    each taking at most its own cost, so no line goes below zero."""
    by_product: dict[Any, list[Any]] = defaultdict(list)
    for line in lines:
        line.discount_agorot = 0
        by_product[line.product_id].append(line)
    for product_id, own in by_product.items():
        product = products.get(product_id)
        deal = deal_of(product, now) if product is not None else None
        unit = unit_agorot(product) if product is not None else None
        if deal is None or unit is None:
            continue
        left = saving_agorot(deal, unit, sum(int(ln.qty) for ln in own))
        for line in own:
            take = min(left, int(line.unit_price_agorot) * int(line.qty))
            line.discount_agorot = take
            left -= take


def line_total_agorot(line: Any) -> int:
    """What one order line costs: price × qty, less the deal's saving.

    The one sum of a line. A line built before the deal existed, or a free
    line, has no saving."""
    discount = int(getattr(line, "discount_agorot", 0) or 0)
    return int(line.unit_price_agorot) * int(line.qty) - discount


def lines_total_agorot(lines: Iterable[Any]) -> int:
    return sum(line_total_agorot(line) for line in lines)
