"""
Module:   product_multi_buy
Purpose:  Quantity prices of a product: «3 ב-100» (N for a set price) or a
          percent off from a quantity, in steps. Which products may have one,
          how much an order line saves, and the one sum of a line that every
          total reads.
Touches:  products.multi_buy_qty / multi_buy_price_agorot / qty_discounts
          (read and set),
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
5. Percent steps (27/12/2026): the highest step the quantity reaches takes
   its percent off every unit of the product, not only the units above it
   (Medusa's quantity price tiers work this way). Add-ons keep their price.
   The saving rounds down to a whole agora. A product has steps or a set,
   and setting one removes the other.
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


def public_steps(
    product: Product, now: datetime | None = None
) -> list[dict[str, int]] | None:
    """The percent steps while they apply, lowest quantity first, else None."""
    steps: Any = product.qty_discounts
    if (
        not steps
        or product_sale.sale_running(product, now)
        or unit_agorot(product) is None
    ):
        return None
    return [
        {"min_qty": int(step["min_qty"]), "percent": int(step["percent"])}
        for step in steps
    ]


def set_steps(product: Product, steps: list[dict[str, int]]) -> None:
    """Set or replace the percent steps; the schema holds their order."""
    if unit_agorot(product) is None:
        raise DealRefused(NOT_ELIGIBLE_DETAIL)
    end_deal(product)
    product.qty_discounts = steps  # type: ignore[assignment]


def end_steps(product: Product) -> None:
    product.qty_discounts = None  # type: ignore[assignment]


def set_deal(product: Product, qty: int, price_agorot: int) -> None:
    """Set or change the deal. The schema already holds qty to 2..20."""
    unit = unit_agorot(product)
    if unit is None:
        raise DealRefused(NOT_ELIGIBLE_DETAIL)
    if not 0 < price_agorot < qty * unit:
        raise DealRefused(NOT_LOWER_DETAIL)
    end_steps(product)
    product.multi_buy_qty = qty  # type: ignore[assignment]
    product.multi_buy_price_agorot = price_agorot  # type: ignore[assignment]


def end_deal(product: Product) -> None:
    product.multi_buy_qty = None  # type: ignore[assignment]
    product.multi_buy_price_agorot = None  # type: ignore[assignment]


def saving_agorot(deal: tuple[int, int], unit: int, total_qty: int) -> int:
    """What N-for-X takes off `total_qty` units at `unit` each."""
    qty, price = deal
    return (total_qty // qty) * (qty * unit - price)


def product_saving_agorot(
    product: Product, total_qty: int, now: datetime | None = None
) -> int:
    """What the product's set or percent steps take off `total_qty` units."""
    unit = unit_agorot(product)
    if unit is None:
        return 0
    deal = deal_of(product, now)
    if deal is not None:
        return saving_agorot(deal, unit, total_qty)
    reached = [
        step["percent"]
        for step in public_steps(product, now) or []
        if total_qty >= step["min_qty"]
    ]
    return total_qty * unit * max(reached, default=0) // 100


def apply(
    lines: Iterable[Any], products: dict[Any, Product], now: datetime | None = None
) -> None:
    """Set discount_agorot on new order lines (rule 3).

    `now` is the moment the lines were priced at: with a clock of its own, a
    sale ending in between would give the sale price and the deal together.

    A product's saving is shared over its lines by their quantity, so no line
    reads as free while another pays in full. Each line takes the rounded-down
    share of the units so far less what is already given: the shares add up to
    the whole saving."""
    by_product: dict[Any, list[Any]] = defaultdict(list)
    for line in lines:
        line.discount_agorot = 0
        by_product[line.product_id].append(line)
    for product_id, own in by_product.items():
        product = products.get(product_id)
        if product is None:
            continue
        total_qty = sum(int(ln.qty) for ln in own)
        saving = product_saving_agorot(product, total_qty, now)
        units = given = 0
        for line in own:
            units += int(line.qty)
            line.discount_agorot = saving * units // total_qty - given
            given += line.discount_agorot


def line_total_agorot(line: Any) -> int:
    """What one order line costs: price × qty, less the deal's saving.

    The one sum of a line. A line built before the deal existed, or a free
    line, has no saving."""
    discount = int(getattr(line, "discount_agorot", 0) or 0)
    return int(line.unit_price_agorot) * int(line.qty) - discount


def lines_total_agorot(lines: Iterable[Any]) -> int:
    return sum(line_total_agorot(line) for line in lines)
