"""
Module:   product_options (service)
Purpose:  The rules every surface shares about a dish's options (MEH-4572):
          what the stored groups are, which picks an order line may carry,
          and what they add to one unit's price.
Touches:  No side effects. Reads Product.option_groups.
Does NOT: write anything (routers/product_options.py writes the list). Does
          NOT trust a price from the client: an option's price is the owner's.
Related:  app/services/product_order_create.py::order_lines,
          app/services/product_order_menu_view.py::menu_product
History:  MEH-4572 (creation)
"""

import uuid
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from app.models.catalog import Product

# Hebrew for the buyer (routers/CLAUDE.md: detail= in Hebrew).
OPTION_REQUIRED_DETAIL = "צריך לבחור בתוספות של המנה"
OPTION_GONE_DETAIL = "תוספת שנבחרה כבר לא זמינה. צריך לעדכן את ההזמנה"
OPTION_TOO_MANY_DETAIL = "נבחרו יותר תוספות ממה שאפשר במנה הזאת"


class OptionRefused(Exception):
    def __init__(self, detail: str, status_code: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


@dataclass(frozen=True)
class OptionChoice:
    """What a line's picks resolve to: the copy kept on the order line, and
    the agorot they add to one unit."""

    picked: list[dict[str, Any]] = field(default_factory=list)
    extra_agorot: int = 0


def groups_of(product: Product) -> list[dict[str, Any]]:
    return list(product.option_groups or [])


def choose(product: Product, option_ids: list[UUID]) -> OptionChoice:
    """The options an order line means, or OptionRefused.

    Every id must be an in-stock option of THIS product; each group's count
    must sit between its min and max. No ids on a product with no required
    group is a plain line.
    """
    wanted = {str(i) for i in option_ids}
    picked: list[dict[str, Any]] = []
    extra = 0
    found: set[str] = set()
    for group in groups_of(product):
        count = 0
        for option in group.get("options", []):
            if option["id"] not in wanted:
                continue
            found.add(option["id"])
            if not option.get("in_stock", True):
                raise OptionRefused(OPTION_GONE_DETAIL, 409)
            count += 1
            price = int(option.get("price_agorot", 0))
            extra += price
            picked.append({"group": group["name"], "name": option["name"], "price_agorot": price})
        if count < int(group.get("min_select", 0)):
            raise OptionRefused(OPTION_REQUIRED_DETAIL, 422)
        if count > int(group.get("max_select", 1)):
            raise OptionRefused(OPTION_TOO_MANY_DETAIL, 422)
    if found != wanted:
        raise OptionRefused(OPTION_GONE_DETAIL, 409)
    return OptionChoice(picked, extra)


def stored_groups(groups_in: list[Any], before: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """The owner's list as it is stored: an id sent that this product already
    had is kept, any other id (or none) gets a fresh one, so an id from
    another product can never be borrowed. Empty = NULL."""
    known = {g["id"] for g in before} | {
        o["id"] for g in before for o in g.get("options", [])
    }

    used: set[str] = set()

    def keep(value: UUID | None) -> str:
        # A known id is kept once; a repeat in the same save (or an id from
        # another product) gets a fresh one, so one pick never means two rows.
        wanted = str(value) if value is not None else None
        fresh = wanted if wanted in known and wanted not in used else str(uuid.uuid4())
        used.add(fresh)
        return fresh

    rows = [
        {
            "id": keep(g.id),
            "name": g.name,
            "min_select": g.min_select,
            "max_select": g.max_select,
            "options": [
                {
                    "id": keep(o.id),
                    "name": o.name,
                    "price_agorot": o.price_agorot,
                    "in_stock": o.in_stock,
                }
                for o in g.options
            ],
        }
        for g in groups_in
    ]
    return rows or None


def option_names(groups: list[dict[str, Any]]) -> list[str]:
    """Every public name in the list (for the AI content check)."""
    return [g["name"] for g in groups] + [o["name"] for g in groups for o in g.get("options", [])]
