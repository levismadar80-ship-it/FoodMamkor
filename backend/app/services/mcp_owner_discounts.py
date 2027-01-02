# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4896)
"""
Module:   mcp_owner_discounts
Purpose:  The discount tools of the owner MCP server: set or change the one
          discount of a product (a sale until a date, several units for one
          price, or a percent off by quantity), and take it off. Preview,
          then confirm, like the page tools.
Touches:  products (the sale and quantity-price columns), only through
          services/product_sale.py and services/product_multi_buy.py, the
          same rules the dashboard's routes call (routers/product_sale.py).
Does NOT: check the token or the owner (oauth_server, before any tool), hold
          a rule of its own on prices or dates, or offer a second discount
          on a product that has one: the dashboard doesn't either.
Related:  services/mcp_owner_page.py `discount_view` (what the tools show),
          services/mcp_owner_page_writes.py (preview, token, budget),
          docs/MCP.md «Owner tools».
History:  27/12/2026, refs MEH-4896 (creation).
"""

from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Any, Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Product
from app.schemas.product_sale import MultiBuyIn, ProductSaleIn, QtyDiscountIn
from app.services import price_jump, product_multi_buy, product_sale
from app.models import product_prices
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _product_view, discount_view
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import (
    _confirm_flag,
    _known_page_args,
    _page_preview,
    _page_token_ok,
    _page_validated,
    _require_write,
    _shekels_arg,
    _stale,
)
from app.services.mcp_owner_product_setup import _own_product
from app.utils.clock import ISRAEL_TZ
from app.utils.money import agorot_from_shekels

_EDIT_URL = "producer/dashboard/edit"
_KINDS = ("sale", "set", "quantity_percent")
# The arguments of each kind; one of another kind is refused, not ignored.
_KIND_ARGS = {
    "sale": {"price_ils", "percent", "last_day"},
    "set": {"units", "price_ils"},
    "quantity_percent": {"steps"},
}
_SALE_NOTE = (
    "After this sale ends, a new sale on the product can open only after 30 "
    "days at the regular price. Changing the regular price ends the sale."
)
_HAS_ANOTHER = (
    "This product already has a discount of another kind. Remove it first with "
    "remove_product_discount."
)

_Change = Callable[[Product], None]


def _price_agorot(value: Any) -> int:
    return agorot_from_shekels(Decimal(_shekels_arg("price_ils", value)))


def _ends_at(value: Any) -> datetime:
    """The end of that day on the Israel clock, as the dashboard sends it."""
    try:
        day = date.fromisoformat(str(value))
    except ValueError:
        raise ToolInputError("last_day must be a date, YYYY-MM-DD") from None
    return datetime.combine(day, time(23, 59), tzinfo=ISRAEL_TZ)


def _require_args(arguments: dict[str, Any], names: tuple[str, ...]) -> None:
    missing = [name for name in names if name not in arguments]
    if missing:
        raise ToolInputError(f"{missing[0]} is required for this kind")


def _sale(arguments: dict[str, Any]) -> _Change:
    _require_args(arguments, ("last_day",))
    data: dict[str, Any] = {"ends_at": _ends_at(arguments["last_day"])}
    if "price_ils" in arguments:
        data["price_agorot"] = _price_agorot(arguments["price_ils"])
    if "percent" in arguments:
        data["percent"] = arguments["percent"]
    body: ProductSaleIn = _page_validated(ProductSaleIn, data)
    return lambda product: product_sale.set_sale(
        product, body.price_agorot, body.ends_at, percent=body.percent
    )


def _set_change(arguments: dict[str, Any]) -> _Change:
    _require_args(arguments, ("units", "price_ils"))
    body: MultiBuyIn = _page_validated(
        MultiBuyIn,
        {
            "qty": arguments["units"],
            "price_agorot": _price_agorot(arguments["price_ils"]),
        },
    )
    return lambda product: product_multi_buy.set_deal(
        product, body.qty, body.price_agorot
    )


def _quantity_percent(arguments: dict[str, Any]) -> _Change:
    _require_args(arguments, ("steps",))
    raw = arguments["steps"]
    if not isinstance(raw, list) or not all(isinstance(step, dict) for step in raw):
        raise ToolInputError("steps must be a list of {from_units, percent}")
    steps = [
        {("min_qty" if key == "from_units" else key): value for key, value in s.items()}
        for s in raw
    ]
    body: QtyDiscountIn = _page_validated(QtyDiscountIn, {"steps": steps})
    return lambda product: product_multi_buy.set_steps(
        product, [step.model_dump() for step in body.steps]
    )


_CHANGES: dict[str, Callable[[dict[str, Any]], _Change]] = {
    "sale": _sale,
    "set": _set_change,
    "quantity_percent": _quantity_percent,
}


def _kind_now(product: Product) -> str | None:
    """Which kind of discount the product holds, one paused or stale included."""
    if product_prices.sale_running(product):
        return "sale"
    if product.multi_buy_qty is not None:
        return "set"
    return "quantity_percent" if product.qty_discounts else None


def _change(product: Product, change: _Change) -> None:
    """Make the change; a refusal of the rules as the HTTP error `_apply` reads."""
    try:
        change(product)
    except (product_sale.SaleRefused, product_multi_buy.DealRefused) as refused:
        raise HTTPException(status_code=409, detail=refused.detail) from refused


def _discount_after(db: Session, product: Product, change: _Change) -> Any:
    """The discount as the save will leave it: the real change, undone at once
    (a savepoint, so nothing of it stays on the row)."""
    trial = db.begin_nested()
    try:
        _change(product, change)
        return discount_view(product)
    except HTTPException as exc:
        raise ToolInputError(str(exc.detail)) from None
    finally:
        trial.rollback()


def _run_discount_write(  # noqa: PLR0913 — one write's whole shape
    ctx: Any,
    tool: str,
    action: str,
    product: Product,
    bound: dict[str, Any],
    change: _Change,
    arguments: dict[str, Any],
    note: str | None = None,
) -> dict[str, Any]:
    db: Session = ctx.db
    if not _confirm_flag(arguments):
        # The token binds the whole product, its discount included: a price
        # or a discount changed since the preview makes it stale.
        view = _product_view(product)
        after = _discount_after(db, product, change)
        preview = _page_preview(
            ctx,
            tool,
            action,
            bound,
            {"discount": view["discount"]},
            {"discount": after},
            bound=view,
        )
        far = None
        if after:  # MEH-4821
            far = price_jump.note_for(
                price_jump.discount_changes(view["price_min_ils"], after)
            )
        if notes := [text for text in (note, far) if text]:
            preview["note"] = " ".join(notes)
        return preview
    # The lock of the dashboard's routes, so two saves cannot both open a sale.
    db.refresh(product, with_for_update=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, bound, _product_view(product), token):
        db.rollback()
        raise _stale()

    def save(_tasks: Any) -> Product:
        _change(product, change)
        db.commit()
        db.refresh(product)
        return product

    saved = _apply(ctx, token, save)
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "product": _product_view(saved),
        "dashboard_url": site_url(_EDIT_URL),
    }


def tool_set_product_discount(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    kind = arguments.get("kind")
    if kind not in _KINDS:
        raise ToolInputError(f"kind must be one of: {', '.join(_KINDS)}")
    _known_page_args(arguments, {"product_id", "kind"} | _KIND_ARGS[kind])
    _require_write(ctx)
    product = _own_product(ctx, arguments)
    change = _CHANGES[kind](arguments)
    if _kind_now(product) not in (None, kind):
        raise ToolInputError(_HAS_ANOTHER)
    bound = {
        "product_id": str(product.id),
        **{
            k: arguments[k]
            for k in ("kind", *sorted(_KIND_ARGS[kind]))
            if k in arguments
        },
    }
    action = f"Set a discount on product «{product.name}»"
    note = _SALE_NOTE if kind == "sale" else None
    return _run_discount_write(
        ctx, "set_product_discount", action, product, bound, change, arguments, note
    )


def _drop_discount(product: Product) -> None:
    kind = _kind_now(product)
    if kind == "sale":
        product_sale.end_sale(product)
    elif kind == "set":
        product_multi_buy.end_deal(product)
    else:
        product_multi_buy.end_steps(product)


def tool_remove_product_discount(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"product_id"})
    _require_write(ctx)
    product = _own_product(ctx, arguments)
    kind = _kind_now(product)
    if kind is None and not _confirm_flag(arguments):
        raise ToolInputError("This product has no discount to remove.")
    action = f"Remove the discount from product «{product.name}»"
    note = _SALE_NOTE if kind == "sale" else None
    bound = {"product_id": str(product.id)}
    return _run_discount_write(
        ctx,
        "remove_product_discount",
        action,
        product,
        bound,
        _drop_discount,
        arguments,
        note,
    )


_PRODUCT = {"type": "string", "format": "uuid", "maxLength": 36}

DISCOUNT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "set_product_discount",
        "title": "Set a product's discount",
        "description": (
            "Give one product (product_id from list_my_products) a discount, "
            "or change the one it has. kind=sale: a lower price until "
            "last_day, at most 29 days from today (price_ils; or percent when its options "
            "have their own prices). kind=set: that many units for one price, "
            "e.g. 3 for 100 (units, price_ils). kind=quantity_percent: percent "
            "off from a number of units (steps). A product has one discount at "
            "a time. Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "product_id": _PRODUCT,
                "kind": {"type": "string", "enum": list(_KINDS)},
                "price_ils": {
                    "type": "number",
                    "minimum": 0.01,
                    "maximum": 10000,
                    "description": "The sale price, or the price of the whole set.",
                },
                "percent": {"type": "integer", "minimum": 1, "maximum": 90},
                "last_day": {
                    "type": "string",
                    "format": "date",
                    "maxLength": 10,
                    "description": "The sale's last day, YYYY-MM-DD, at most 29 days after its first.",
                },
                "units": {
                    "type": "integer",
                    "minimum": product_multi_buy.MIN_QTY,
                    "maximum": product_multi_buy.MAX_QTY,
                    "description": "How many units the set holds.",
                },
                "steps": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 3,
                    "description": "Smallest quantity first; each step gives more.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "from_units": {
                                "type": "integer",
                                "minimum": 2,
                                "maximum": 99,
                            },
                            "percent": {"type": "integer", "minimum": 1, "maximum": 90},
                        },
                        "required": ["from_units", "percent"],
                        "additionalProperties": False,
                    },
                },
                **_CONFIRM,
            },
            "required": ["product_id", "kind"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "remove_product_discount",
        "title": "Remove a product's discount",
        "description": (
            "End the sale, or remove the quantity price, of one product "
            "(product_id from list_my_products). The regular price is back at "
            "once. Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"product_id": _PRODUCT, **_CONFIRM},
            "required": ["product_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

DISCOUNT_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "set_product_discount": tool_set_product_discount,
    "remove_product_discount": tool_remove_product_discount,
}
