# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner customers tool PR)
"""
Module:   mcp_owner_customers
Purpose:  The owner's AI tool for how many customers she has: how many came
          back, how many are new, how many have not ordered for a while.
Touches:  product_orders, read only, through product_order_customers
          .customer_numbers.
Does NOT: return a name, a phone, a town, a note or a sum of anyone. Customers
          gave their details to have an order handled, and what an AI app has
          read stays with the company that runs it.
Related:  services/product_order_customers.py (the dashboard's list and the
          meaning of «customer») · docs/MCP.md «Owner tools».
History:  Sapir 27/12/2026 «מאשרת» on numbers without names (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable

from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _READ, _require
from app.services.product_order_customers import customer_numbers

_CUSTOMERS_URL = "producer/dashboard/orders?tab=customers"
_QUIET_MIN, _QUIET_DEFAULT, _QUIET_MAX = 14, 60, 365


def tool_get_customer_numbers(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if set(arguments) - {"quiet_days"}:
        raise ToolInputError("get_customer_numbers takes only quiet_days")
    _require(ctx, "business:read")
    days = arguments.get("quiet_days", _QUIET_DEFAULT)
    whole = isinstance(days, int) and not isinstance(days, bool)
    if not whole or not _QUIET_MIN <= days <= _QUIET_MAX:
        raise ToolInputError(
            f"quiet_days must be a whole number from {_QUIET_MIN} to {_QUIET_MAX}"
        )
    return {
        **customer_numbers(ctx.db, ctx.session.producer.id, days),
        "quiet_days": days,
        "dashboard_url": site_url(_CUSTOMERS_URL),
    }


CUSTOMER_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_customer_numbers",
        "title": "How many customers",
        "description": (
            "How many people ordered from her through the site: all, those who "
            "ordered more than once, the last 30 days (new and coming back), "
            "and quiet ones, who ordered at least twice but not in the last "
            "quiet_days (default 60). Numbers only: who they are is in the "
            "dashboard (dashboard_url)."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "quiet_days": {
                    "type": "integer",
                    "minimum": _QUIET_MIN,
                    "maximum": _QUIET_MAX,
                }
            },
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
]

CUSTOMER_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_customer_numbers": tool_get_customer_numbers,
}
