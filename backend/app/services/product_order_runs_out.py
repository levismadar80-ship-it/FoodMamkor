# guard-ok: new module; its [tool.mypy].files line waits for Sapir, pyproject.toml is hers to edit
"""
Module:   product_order_runs_out
Purpose:  «אם משהו נגמר» (MEH-4875): what the buyer asked for in advance if a
          product of the order runs out. One choice for the whole order.
          NULL = take it off, the default, which is what «לסמן שנגמר»
          (product_order_sold_out) does; «replace» and «ask» leave the order
          as it is and list it, until the business has spoken to the buyer.
Does NOT: replace a product: the site keeps no replacement, the two agree
          on it between them.
Related:  app/services/product_order_sold_out.py, app/schemas/product_order_buy.py
History:  MEH-4875 (creation)
"""

from typing import Any

# What the business reads in the new-order email; the board has the same words
# in frontend/messages (dashboard.producer.orders.card).
_BUSINESS_TEXT = {
    "replace": "להחליף במשהו דומה",
    "ask": "לדבר קודם עם הלקוח",
}


def runs_out_choice(body: Any, owner: Any) -> str | None:
    """What to keep on the order. Nothing for the default, for an order the
    business typed, or when there is one product: with it gone nothing is left
    to replace or keep."""
    if owner is not None or body.runs_out not in _BUSINESS_TEXT:
        return None
    return body.runs_out if len({ln.product_id for ln in body.items}) > 1 else None


def business_line(order: Any) -> str:
    """The email's line; empty for the default."""
    text = _BUSINESS_TEXT.get(str(order.runs_out or ""))
    return f"אם משהו נגמר: {text}\n" if text else ""
