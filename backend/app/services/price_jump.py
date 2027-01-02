# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4821)
"""
Module:   price_jump
Purpose:  Which new prices are so far from the one of today that a digit may be
          missing or added (80 that became 8), and the note an AI app gets
          about them in its preview.
Touches:  nothing.
Does NOT: refuse a price: the owner decides. Nor ask on the site's own screens
          (frontend/lib/price-jump.js, the same limit from server-form-constants).
Related:  services/mcp_owner_page_writes.py, services/mcp_owner_discounts.py,
          services/mcp_owner_product_setup.py (the sizes)
History:  MEH-4821 (creation, 01/01/2027)
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from app.limits import PRICE_JUMP_TIMES

NOTE = (
    "One of the new prices is far from the price of today. A digit may be "
    "missing or added: show the owner both prices and ask if this is right "
    "before you confirm."
)


# What the tools' views hold: shekels as text, a number, or no price.
_Price = str | float | None


def far(before: _Price, after: _Price) -> bool:
    """Both are prices, in one unit, and one is at least three times the other."""
    was, now = float(before or 0), float(after or 0)
    return min(was, now) > 0 and max(was, now) >= PRICE_JUMP_TIMES * min(was, now)


def note_for(changes: Iterable[tuple[_Price, _Price]]) -> str | None:
    return NOTE if any(far(before, after) for before, after in changes) else None


def discount_changes(
    regular: _Price, discount: dict[str, Any]
) -> list[tuple[_Price, _Price]]:
    """The price without a discount and with it, by its kind (the view of
    mcp_owner_page.discount_view). A percent is the same for every size."""
    percents = [step["percent"] for step in discount.get("steps") or []]
    if discount.get("percent") is not None:
        percents.append(discount["percent"])
    if percents:
        return [(100, 100 - max(percents))]
    if discount["kind"] == "set":
        return [(float(regular or 0) * discount["units"], discount["price_ils"])]
    return [(discount.get("regular_price_ils"), discount["price_ils"])]
