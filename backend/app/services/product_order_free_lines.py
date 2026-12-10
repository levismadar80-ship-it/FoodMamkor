"""
Module:   product_order_free_lines
Purpose:  Turn the business's lines that are not on its menu (MEH-4518) into
          order lines: no product, the owner's own name and price, never an
          estimate, never alcohol.
Does NOT: check a day, a lead time or a daily stock: those belong to a
          product, and a free line has none (product_order_create runs them
          on the menu lines only). Does NOT write to the DB.
Related:  app/schemas/product_order_owner_add.py (FreeLineIn),
          app/services/product_order_create.py::order_lines (the menu lines)
History:  MEH-4518 (creation, stage B)
"""

from collections.abc import Sequence

from app.models.product_orders import ProductOrderItem
from app.schemas.product_order_owner_add import FreeLineIn


def free_lines(free: Sequence[FreeLineIn]) -> list[ProductOrderItem]:
    """One order line per free line, in the order the business wrote them."""
    return [
        ProductOrderItem(
            product_id=None,
            name=line.name,
            unit_price_agorot=line.unit_price_agorot,
            price_is_estimate=False,
            price_unit="unit",
            qty=line.qty,
            contains_alcohol=False,
        )
        for line in free
    ]
