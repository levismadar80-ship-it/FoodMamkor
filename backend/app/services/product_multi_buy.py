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

1. A set needs one fixed price per item, like a sale: no range, no size with
   its own price, and an item counted in units (not per kg), so «3» means
   three of the same thing. Percent steps need an exact price of every size
   (rule 6).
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
6. Sizes at different prices (27/12/2026): the quantity counts over all the
   sizes together, and each line saves the percent of its own size's price.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from itertools import accumulate
from typing import Any, Iterable

from app.models.catalog import Product
from app.models.product_orders import WEIGHED_PRICE_UNITS
from app.services import product_sale, product_variants

MIN_QTY = 2
MAX_QTY = 20

NOT_ELIGIBLE_DETAIL = (
    "אפשר לתת מחיר לכמות רק למוצר עם מחיר אחד קבוע ליחידה, בלי מחיר נפרד לכל גודל"
)
STEPS_NOT_ELIGIBLE_DETAIL = "אפשר לתת הנחה באחוזים רק למוצר שנמכר ביחידות ויש לו מחיר קבוע, או מחיר קבוע לכל אפשרות"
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


def unit_prices(product: Product) -> dict[Any, int] | None:
    """The exact price of one unit of each size, by size id (None = a product
    without sizes), or None when the product is weighed or a size it sells has
    no exact price."""
    if product.price_unit in WEIGHED_PRICE_UNITS:
        return None
    if product_variants.priced_by_size(product):
        return product_sale.size_prices(product)
    own = product_sale.own_agorot(product)
    if own is None:
        return None
    return {v.id: own for v in product_variants.variants_of(product)} or {None: own}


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
        or unit_prices(product) is None
    ):
        return None
    return [
        {"min_qty": int(step["min_qty"]), "percent": int(step["percent"])}
        for step in steps
    ]


def set_steps(product: Product, steps: list[dict[str, int]]) -> None:
    """Set or replace the percent steps; the schema holds their order."""
    if unit_prices(product) is None:
        raise DealRefused(STEPS_NOT_ELIGIBLE_DETAIL)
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


def _sold_at(line: Any, today: int) -> int:
    """One unit's price before its add-ons: today's, or the lower one the line
    was sold at. An edited order keeps its price, so a line bought in a sale
    gets no deal on top of it."""
    addons = sum(
        int(picked["price_agorot"]) * int(picked.get("qty", 1))
        for picked in getattr(line, "options", None) or []
    )
    return min(today, int(line.unit_price_agorot) - addons)


def _set_savings(product: Product, lines: list[Any], now: datetime | None) -> list[int]:
    """What the set saves over the first lines, for each count of lines. Shared
    by what each line costs, so no line reads as free while another pays in
    full. A line sold below the set's own price per unit is not part of it."""
    deal, unit = deal_of(product, now), unit_agorot(product)
    if deal is None or unit is None:
        return [0] * len(lines)
    qty, price = deal
    sold = [(int(line.qty), _sold_at(line, unit)) for line in lines]
    in_set = [(count, each) if each * qty >= price else (0, 0) for count, each in sold]
    total = sum(count for count, _ in in_set)
    worth = list(accumulate(count * each for count, each in in_set))
    sets = total // qty
    if sets == 0:
        return [0] * len(lines)
    saving = worth[-1] * sets * qty // total - sets * price
    return [saving * so_far // worth[-1] for so_far in worth]


def _step_savings(
    product: Product, lines: list[Any], now: datetime | None
) -> list[int]:
    """The same for the percent steps: the highest step the units of all the
    lines reach, off the price of each line's own size (rule 6)."""
    prices = unit_prices(product) or {}
    total = sum(int(line.qty) for line in lines)
    reached = [
        step["percent"]
        for step in public_steps(product, now) or []
        if total >= step["min_qty"]
    ]
    percent = max(reached, default=0)
    if percent == 0:
        return [0] * len(lines)

    def off(line: Any) -> int:
        """In hundredths of an agora, down to today's discounted price."""
        today = prices.get(getattr(line, "variant_id", None), 0)
        each = _sold_at(line, today) * 100 - today * (100 - percent)
        return int(line.qty) * max(0, each)

    return [so_far // 100 for so_far in accumulate(off(line) for line in lines)]


def apply(
    lines: Iterable[Any], products: dict[Any, Product], now: datetime | None = None
) -> None:
    """Set discount_agorot on new order lines (rule 3).

    `now` is the moment the lines were priced at: with a clock of its own, a
    sale ending in between would give the sale price and the deal together.

    Each line takes the rounded-down saving of the lines so far less what is
    already given: the shares add up to the whole saving."""
    by_product: dict[Any, list[Any]] = defaultdict(list)
    for line in lines:
        line.discount_agorot = 0
        by_product[line.product_id].append(line)
    for product_id, own in by_product.items():
        product = products.get(product_id)
        if product is None:
            continue
        if deal_of(product, now) is not None:
            savings = _set_savings(product, own, now)
        else:
            savings = _step_savings(product, own, now)
        given = 0
        for line, so_far in zip(own, savings, strict=True):
            line.discount_agorot = so_far - given
            given = so_far


def line_total_agorot(line: Any) -> int:
    """What one order line costs: price × qty, less the deal's saving.

    The one sum of a line. A line built before the deal existed, or a free
    line, has no saving."""
    discount = int(getattr(line, "discount_agorot", 0) or 0)
    return int(line.unit_price_agorot) * int(line.qty) - discount


def lines_total_agorot(lines: Iterable[Any]) -> int:
    return sum(line_total_agorot(line) for line in lines)
