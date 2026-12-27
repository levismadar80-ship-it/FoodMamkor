# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner customers tool PR)
"""
Module:   mcp_owner_customers
Purpose:  The owner's AI tools for her customers: how many came back, are new
          or have not ordered for a while; and, only for an app she let see
          customer details, who they are.
Touches:  product_orders, read only, through product_order_customers.
Does NOT: return a phone, a town, a note or a sum of anyone, or a name through
          a connection without the switch. Customers gave their details to
          have an order handled, and what an AI app has read stays with the
          company that runs it.
Related:  services/product_order_customers.py (the dashboard's list and the
          meaning of «customer») · docs/MCP.md «Owner tools».
History:  Sapir 27/12/2026 «מאשרת»: numbers for everyone, names behind the
          switch and only from orders since CUSTOMER_LIST_FROM (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable

from app.services.mcp_customer_details import CUSTOMER_LIST_FROM
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_orders import _access
from app.services.mcp_owner_page import _READ
from app.services.mcp_paging import OFFSET_SCHEMA, next_offset, offset_of
from app.services.product_order_customers import customer_names, customer_numbers

_CUSTOMERS_URL = "producer/dashboard/orders?tab=customers"
# A few fixed windows: stepping a free number a day at a time would show the
# day one unnamed customer last ordered (review, 27/12).
_QUIET_DEFAULT = 60
_QUIET_WINDOWS = (30, _QUIET_DEFAULT, 90, 180)
_NAMES_PAGE = 50
# The dashboard chat never sees customer details, so it is not offered these.
CONNECTED_APPS_ONLY = frozenset({"list_my_customers"})


def _quiet_days(arguments: dict[str, Any], default: int | None) -> int | None:
    days = arguments.get("quiet_days", default)
    if days is not None and (type(days) is not int or days not in _QUIET_WINDOWS):
        raise ToolInputError("quiet_days must be 30, 60, 90 or 180")
    return days


def tool_get_customer_numbers(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if set(arguments) - {"quiet_days"}:
        raise ToolInputError("get_customer_numbers takes only quiet_days")
    _access(ctx, "business:read")
    days = _quiet_days(arguments, _QUIET_DEFAULT) or _QUIET_DEFAULT
    return {
        **customer_numbers(ctx.db, ctx.session.producer.id, days),
        "quiet_days": days,
        "names": ctx.session.customer_details_hidden or "list_my_customers has them.",
        "dashboard_url": site_url(_CUSTOMERS_URL),
    }


def tool_list_my_customers(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if set(arguments) - {"quiet_days", "offset"}:
        raise ToolInputError("list_my_customers takes only quiet_days and offset")
    _access(ctx, "business:read")
    hidden = ctx.session.customer_details_hidden
    if hidden is not None:
        raise ToolInputError(hidden)
    offset = offset_of(arguments)
    rows, total = customer_names(
        ctx.db,
        ctx.session.producer.id,
        since=CUSTOMER_LIST_FROM,
        quiet_days=_quiet_days(arguments, None),
        page=(offset, _NAMES_PAGE),
    )
    return {
        "customers": rows,
        "total": total,
        "next_offset": next_offset(offset, len(rows), total),
        "orders_since": CUSTOMER_LIST_FROM.date().isoformat(),
        "dashboard_url": site_url(_CUSTOMERS_URL),
    }


_QUIET_SCHEMA: dict[str, Any] = {
    "type": "integer",
    "enum": list(_QUIET_WINDOWS),
    "minimum": min(_QUIET_WINDOWS),
    "maximum": max(_QUIET_WINDOWS),
}

CUSTOMER_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_customer_numbers",
        "title": "How many customers",
        "description": (
            "How many people ordered from her through the site: all, those who "
            "ordered more than once, the last 30 days (new, or coming back: "
            "ordered before those 30 days too), "
            "and quiet ones, who ordered at least twice but not in the last "
            "quiet_days (default 60). Numbers only."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "quiet_days": _QUIET_SCHEMA,
            },
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "list_my_customers",
        "title": "Who ordered",
        "description": (
            "Her customers by name: how many orders and when the last one was, "
            "latest first. quiet_days: only those who ordered at least twice, "
            "but not in that many days. Works only when she let this app see "
            "customer details; the refusal says where she switches it on. "
            "Orders before orders_since are not counted."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"quiet_days": _QUIET_SCHEMA, "offset": OFFSET_SCHEMA},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
]

CUSTOMER_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_customer_numbers": tool_get_customer_numbers,
    "list_my_customers": tool_list_my_customers,
}
