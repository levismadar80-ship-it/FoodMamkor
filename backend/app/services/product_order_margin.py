# guard-ok: backend/pyproject.toml is edit-denied in project threads; Sapir adds this module to [tool.mypy].files (PR body)
"""
Module:   product_order_margin
Purpose:  MEH-3962 (after Cake it): what is left for the business from an
          order once the cost of what it sold is taken off — «נשאר לכם».
          The cost is copied onto each line at ordering (line_cost), so a
          later edit of the product never rewrites an old order.
Touches:  reads product_order_items.unit_*_agorot; writes nothing.
Does NOT: show anything to the buyer (BusinessOrderOut only), count the
          delivery fee (its own cost is unknown; Shopify's profit report
          leaves shipping out the same way), or guess: an order with a line
          whose cost or final price is unknown gets no figure.
Related:  services/product_order_create.py order_lines (the copy),
          services/product_order_views.py business_view (the figure),
          models/catalog.py Product.cost_*_agorot.
History:  MEH-3962 (creation, 09/12/2026).
"""

from typing import Any

from app.models.product_orders import WEIGHED_PRICE_UNITS, ProductOrder
from app.services import product_multi_buy  # «3 ב-100»: the one line sum

# A cancelled, refused, lapsed or not-collected order earned nothing to keep.
_NO_SALE = ("declined", "cancelled", "expired", "no_show")


def line_cost(product: Any, variant: Any) -> dict[str, int | None]:
    """The unit cost to copy onto a new order line. A size or flavour carries
    its own cost, one sum that already holds her work, so it sits whole in the
    materials half. One left blank copies none, not the product's cost: a big
    cake costs more than a small one, and a wrong figure is worse than none."""
    if variant is not None:
        return {
            "unit_materials_agorot": variant.cost_agorot,
            "unit_labour_agorot": None,
        }
    return {
        "unit_materials_agorot": product.cost_materials_agorot,
        "unit_labour_agorot": product.cost_labour_agorot,
    }


def _line_costs(order: ProductOrder) -> tuple[int, int] | None:
    """Materials and work over every line, or None when a line has no cost,
    or is weighed (its cost per kilo times an estimated weight is a guess)."""
    materials = labour = 0
    for line in order.items:
        if line.price_unit in WEIGHED_PRICE_UNITS:
            return None
        if line.unit_materials_agorot is None and line.unit_labour_agorot is None:
            return None
        materials += int(line.unit_materials_agorot or 0) * int(line.qty)
        labour += int(line.unit_labour_agorot or 0) * int(line.qty)
    return materials, labour


def _lines_total(order: ProductOrder) -> int:
    return product_multi_buy.lines_total_agorot(order.items)


def order_margin(order: ProductOrder) -> dict[str, int] | None:
    """{materials_agorot, labour_agorot, left_agorot} for the goods of the
    order, or None when the figure would be a guess."""
    if order.status in _NO_SALE or not order.items:
        return None
    has_estimate = any(line.price_is_estimate for line in order.items)
    if has_estimate and order.final_total_agorot is None:
        return None
    costs = _line_costs(order)
    if costs is None:
        return None
    goods = order.final_total_agorot
    if goods is None:
        goods = order.estimated_total_agorot
    elif not has_estimate and goods > _lines_total(order):
        # A total raised above the lines (extras agreed in a proposal) sells
        # something whose cost was never copied: no figure rather than a
        # flattering one. A lower total (a discount) is exact.
        return None
    materials, labour = costs
    return {
        "materials_agorot": materials,
        "labour_agorot": labour,
        "left_agorot": int(goods) - materials - labour,
    }
