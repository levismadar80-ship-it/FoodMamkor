# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner page tools PR)
"""
Module:   mcp_owner_page
Purpose:  The page tools of the owner MCP server (/api/mcp/owner): what an AI
          app the owner connected may read about HER page and products.
          Step 1 (this file today) is read-only: get_my_page, tool_list_my_products.
Touches:  reads the connected producer row and its non-draft products.
Does NOT: write anything, check the token or the owner
          (services/oauth_server.owner_session_for_token runs first), or
          speak JSON-RPC (services/mcp_protocol.py).
Related:  services/mcp_owner_tools.py (the server) ·
          services/mcp_owner_orders.py (the order tools) ·
          services/mcp_output_docs.py (one line per returned field) ·
          routers/producer_me.py list_my_products (the same product set) ·
          docs/MCP.md «Owner tools».
History:  owner page tools step 1 (08/12/2026, refs MEH-2109).

Shapes are chosen so every field has a fixed name an app can be told about:
special_hours is stored keyed by date, and is returned as a list of
{date, ranges, note}.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any, Callable, cast
from uuid import UUID

from app.models import Product
from app.services import product_multi_buy, product_sale
from app.services.holiday_hours import HOLIDAY_NAMES, question_for
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_paging import OFFSET_SCHEMA, next_offset, offset_of
from app.utils.clock import ISRAEL_TZ, israel_iso

PRODUCTS_MAX = 50
_DAYS = ("sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday")
_EDIT_URL = "producer/dashboard/edit"


def _require(ctx: Any, scope: str) -> None:
    if not ctx.session.has_scope(scope):
        raise ToolInputError(
            f"This connection was not given '{scope}'. Ask the owner to connect again."
        )


def _day_ranges(value: Any) -> list[dict[str, str]]:
    """One day's ranges, in the canonical list shape (legacy dict accepted)."""
    items = [value] if isinstance(value, dict) else (value or [])
    return [
        {"open": str(r.get("open")), "close": str(r.get("close"))}
        for r in items
        if isinstance(r, dict)
    ]


def _order_window(raw: Any) -> dict[str, list[dict[str, str]]] | None:
    if not isinstance(raw, dict):
        return None
    return {day: _day_ranges(raw[day]) for day in _DAYS if day in raw}


def holiday_days(asked: dict[str, Any] | None) -> list[dict[str, str]]:
    """question_for's days with the holiday's Hebrew name, not its key."""
    days = (asked or {}).get("days", [])
    return [{"date": d["date"], "holiday": HOLIDAY_NAMES[d["holiday"]]} for d in days]


def _special_hours(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, dict):
        return []
    out = []
    for day in sorted(raw):
        entry = raw[day] if isinstance(raw[day], dict) else {}
        out.append(
            {
                "date": day,
                "ranges": _day_ranges(entry.get("ranges")),
                "note": entry.get("note"),
            }
        )
    return out


def _payment(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    return {
        "methods": list(raw.get("methods") or []),
        "timing": raw.get("timing"),
        "note": raw.get("note"),
        "link": raw.get("link"),
    }


def get_my_page(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("get_my_page takes no arguments")
    _require(ctx, "business:read")
    p = ctx.session.producer
    vacation = p.vacation_until
    return {
        "name": p.name,
        "availability_state": p.availability_state,
        "vacation_until": vacation.isoformat() if vacation else None,
        # MEH-4611: the tool's description names opening hours; send them.
        "opening_hours": p.opening_hours,
        "order_window": _order_window(p.order_window),
        "special_hours": _special_hours(p.special_hours),
        "holiday_days_not_set": holiday_days(question_for(p)),
        "payment": _payment(p.payment_info),
        "offers_delivery": bool(p.offers_delivery),
        "delivery_fee_ils": p.delivery_fee,
        "free_delivery_above_ils": p.free_delivery_above,
        "delivery_min_order_ils": p.delivery_min_order,
        "order_days_ahead": p.order_lead_days,  # MEH-4145
        "dashboard_url": site_url(_EDIT_URL),
    }


def _ils_text(value: Any) -> str | None:
    if value is None:
        return None
    # format "f": normalize() alone turns 110.00 into "1.1E+2".
    return format(Decimal(value).normalize(), "f")


def _season_day(value: Any) -> str | None:
    # Any: the legacy Column-style model types a date column as Column[date].
    return israel_iso(value)


def _agorot_text(agorot: Any) -> str | None:
    return None if agorot is None else _ils_text(Decimal(int(agorot)) / 100)


def discount_view(product: Product) -> dict[str, Any] | None:
    """The product's one discount, as the dashboard holds it, or None. A
    quantity price the page does not apply now (the regular price changed
    under it, or a sale runs) says so in `applies_now`."""
    sale = product_sale.public_sale(product)
    if sale is not None:
        # A percent sale is on options with prices of their own: no one price.
        one_price = sale.get("percent") is None
        return {
            "kind": "sale",
            "price_ils": _agorot_text(sale["price_agorot"]) if one_price else None,
            "regular_price_ils": (
                _agorot_text(sale["regular_agorot"]) if one_price else None
            ),
            "percent": sale.get("percent"),
            "last_day": sale["ends_at"].astimezone(ISRAEL_TZ).date().isoformat(),
            "applies_now": True,
        }
    if product.multi_buy_qty is not None:
        return {
            "kind": "set",
            "units": int(product.multi_buy_qty),
            "price_ils": _agorot_text(product.multi_buy_price_agorot),
            "applies_now": product_multi_buy.deal_of(product) is not None,
        }
    if product.qty_discounts:
        return {
            "kind": "quantity_percent",
            "steps": [
                {"from_units": int(s["min_qty"]), "percent": int(s["percent"])}
                for s in product.qty_discounts
            ],
            "applies_now": product_multi_buy.public_steps(product) is not None,
        }
    return None


def _product_view(product: Product) -> dict[str, Any]:
    return {
        "id": str(product.id),
        "name": product.name,
        "description": product.description,
        "price_min_ils": _ils_text(product.price_min),
        "price_max_ils": _ils_text(product.price_max),
        "price_unit": product.price_unit,
        "in_stock": bool(product.in_stock),
        "ingredients": product.ingredients,
        "allergens": list(product.allergens or []),
        "may_contain": list(product.may_contain or []),
        "no_allergens": bool(product.no_allergens),
        "contains_alcohol": bool(product.contains_alcohol),
        "alcohol_strong": bool(product.alcohol_strong),
        "storage_info": product.storage_info,
        "sold_from": _season_day(product.available_from),
        "sold_until": _season_day(product.available_until),
        "min_order_qty": product.min_order_qty,
        "order_qty_step": product.order_qty_step,
        "goes_with": [
            str(i) for i in cast(list[UUID] | None, product.pairs_with) or []
        ],
        "gluten_detail": product.gluten_detail,
        "nuts_detail": product.nuts_detail,
        "vegan": bool(product.is_vegan),
        "vegetarian": bool(product.is_vegetarian),
        "gluten_free": bool(product.is_gluten_free),
        "discount": discount_view(product),
    }


def _product_sizes(product: Product) -> list[dict[str, Any]]:
    """The product's sizes or flavours, whose ids edit_order_items takes."""
    return [
        {
            "variant_id": str(size.id),
            "name": size.name,
            "price_agorot": size.price_agorot,
            "in_stock": bool(size.in_stock),
        }
        for size in product.variants
    ]


def tool_list_my_products(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    unknown = set(arguments) - {"limit", "offset"}
    if unknown:
        raise ToolInputError(f"Unknown argument: {sorted(unknown)[0]}")
    _require(ctx, "business:read")
    limit = arguments.get("limit", 20)
    if (
        not isinstance(limit, int)
        or isinstance(limit, bool)
        or not 1 <= limit <= PRODUCTS_MAX
    ):
        raise ToolInputError(f"limit must be a whole number from 1 to {PRODUCTS_MAX}")
    offset = offset_of(arguments)
    # MEH-2312: drafts belong to the admin import until approved — the same
    # set the dashboard's GET /producers/me/products shows.
    query = ctx.db.query(Product).filter(
        Product.producer_id == ctx.session.producer.id,
        Product.is_draft.is_(False),
    )
    total = query.count()
    rows = (
        query.order_by(
            Product.position.asc().nullslast(), Product.name.asc(), Product.id
        )
        .offset(offset)
        .limit(limit)
        .all()
    )
    products = [{**_product_view(row), "sizes": _product_sizes(row)} for row in rows]
    # A partner deleted since is not hers to name any more.
    named = {UUID(i) for view in products for i in view["goes_with"]}
    if named:
        live = {
            str(i)
            for (i,) in query.with_entities(Product.id).filter(Product.id.in_(named))
        }
        for view in products:
            view["goes_with"] = [i for i in view["goes_with"] if i in live]
    return {
        "products": products,
        "total": total,
        "shown": len(rows),
        "next_offset": next_offset(offset, len(rows), total),
        "dashboard_url": site_url(_EDIT_URL),
    }


_READ = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "openWorldHint": False,
    "idempotentHint": True,
}

PAGE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_my_page",
        "title": "My page details",
        "description": (
            "The parts of the owner's page she can change from here: whether "
            "she takes orders now or is on a break, opening hours, order "
            "hours per weekday, special dates, payment and delivery costs."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "list_my_products",
        "title": "My products",
        "description": (
            "The products on the owner's page, in her order: price, unit, "
            "stock, ingredients, allergens and storage."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1, "maximum": PRODUCTS_MAX},
                "offset": OFFSET_SCHEMA,
            },
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
]

PAGE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_my_page": get_my_page,
    "list_my_products": tool_list_my_products,
}
