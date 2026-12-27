# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (day and month reports PR)
"""
Module:   mcp_owner_reports
Purpose:  The owner's AI tools for two summaries her dashboard shows: «מה
          להכין» (what to prepare, a week ahead) and «סיכום החודש» (one
          month's orders, money in and what is left).
Touches:  reads only, through services/product_daily_stock.prep_list and
          services/product_order_month_report.month_report.
Does NOT: compute a figure of its own: a number here is the number on the
          dashboard. Does NOT return who paid or ordered; the month's payment
          rows hold customers' names, so only their count and sum by method
          are sent.
Related:  routers/product_order_offer.py (/orders/prep) ·
          routers/product_order_month_report.py (/product-orders/month) ·
          docs/MCP.md «Owner tools».
History:  what the dashboard can tell her, her assistant can too (Sapir
          26/12/2026, refs MEH-2109).
"""

from __future__ import annotations

from collections import Counter
from typing import Any, Callable

from fastapi import HTTPException

from app.api_errors import detail_text
from app.services import product_daily_stock
from app.services.billing_summary import Month
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_orders import (
    _ORDERS_URL,
    _access,
    _iso_time,
    _known,
    _shekels,
)
from app.services.mcp_owner_page import _READ
from app.services.product_order_month_report import month_report
from app.utils.clock import israel_today

_LINE = (
    "name",
    "variant_name",
    "confirmed",
    "waiting",
    "price_unit",
    "limit",
    "product_limit",
)
_ADD_ON = ("group", "name", "confirmed", "waiting")
_GROUP_BUY = ("title", "product_name", "unit", "units", "funded")


def _prep_day(day: dict[str, Any]) -> dict[str, Any]:
    return {
        "day": day["day"].isoformat(),
        "products": [
            {
                **{key: line[key] for key in _LINE},
                "add_ons": [
                    {key: add_on[key] for key in _ADD_ON} for add_on in line["add_ons"]
                ],
            }
            for line in day["lines"]
        ],
        "group_buys": [{key: g[key] for key in _GROUP_BUY} for g in day["group_buys"]],
        "rescue_bags": [
            {
                "name": bag["item_name"],
                "bags": bag["qty_total"],
                "reserved": bag["reserved"],
                "pickup_start": _iso_time(bag["pickup_start"]),
                "pickup_end": _iso_time(bag["pickup_end"]),
            }
            for bag in day["bags"]
        ],
    }


def tool_get_prep_list(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, set())
    access = _access(ctx, "business:read")
    today = israel_today()
    days = product_daily_stock.prep_list(ctx.db, access.producer_id, today)
    return {
        "today": today.isoformat(),
        "days": [_prep_day(day) for day in days],
        "dashboard_url": site_url(_ORDERS_URL),
    }


def _picked_month(arguments: dict[str, Any]) -> Month:
    raw = arguments.get("month")
    if raw is None:
        return Month.current()
    try:
        return Month.parse(raw if isinstance(raw, str) else "")
    except ValueError:
        raise ToolInputError("month must be YYYY-MM, e.g. 2026-12") from None


def _received_by_method(payments: list[Any]) -> list[dict[str, Any]]:
    sums: Counter[str] = Counter()
    counts: Counter[str] = Counter()
    for payment in payments:
        sums[payment["method"]] += payment["amount_agorot"]
        counts[payment["method"]] += 1
    return [
        {"method": method, "payments": counts[method], "total": _shekels(total)}
        for method, total in sums.most_common()
    ]


def tool_get_month_summary(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, {"month"})
    access = _access(ctx, "business:read")
    month = _picked_month(arguments)
    try:
        report = month_report(ctx.db, access.producer_id, month)
    except HTTPException as exc:
        raise ToolInputError(detail_text(exc.detail)) from None
    return {
        "month": report["month"],
        "orders": report["orders"],
        "total": _shekels(report["total_agorot"]),
        "received": _shekels(report["received_agorot"]),
        "received_by_method": _received_by_method(report["payments"]),
        "cost": _shekels(report["cost_agorot"]),
        "left": _shekels(report["left_agorot"]),
        "orders_without_cost": report["without_cost"],
        "top_products": [
            {
                "name": top["name"],
                "variant_name": top["variant_name"],
                "qty": top["qty"],
                "total": _shekels(top["total_agorot"]),
            }
            for top in report["top_products"]
        ],
        "site_orders_by_source": [
            {"source": source, "orders": count}
            for source, count in report["channels"].items()
            if count
        ],
        "dashboard_url": site_url(_ORDERS_URL),
    }


REPORT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_prep_list",
        "title": "What to prepare",
        "description": (
            "What to prepare, today and the next six days: per day, how many of "
            "each product and size are in confirmed orders and in orders still "
            "waiting for her answer, with add-ons, group buys and rescue bags. "
            "Only days that have something. Counts only, no customers."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "get_month_summary",
        "title": "A month in numbers",
        "description": (
            "One month of her orders: how many, their total, what she recorded "
            "as received, the products that sold most, and what she earned "
            "after the product costs she entered. An order counts in the month it is due to be "
            "handed over; a payment in the month it was paid, so the two may differ. "
            "Group buys and rescue bags are not in it. Not a tax document."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "month": {
                    "type": "string",
                    "maxLength": 7,
                    "description": "YYYY-MM. Leave out for the current month.",
                }
            },
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
]

REPORT_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_prep_list": tool_get_prep_list,
    "get_month_summary": tool_get_month_summary,
}
