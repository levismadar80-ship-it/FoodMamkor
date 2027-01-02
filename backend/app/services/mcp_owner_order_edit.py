"""
Module:   mcp_owner_order_edit
Purpose:  The `edit_order_items` tool of the owner MCP server: an AI app the
          business owner connected changes what a confirmed order holds (a
          quantity, a line off, a menu line or a free line added), as the
          dashboard's «לשנות» does and through the same service function.
Touches:  product_orders / product_order_items / product_order_events, through
          services/product_order_edit.py edit_order.
Does NOT: take a line off because it was left out: the caller names only what
          changes, and qty 0 takes a line off. (The dashboard's route takes
          the whole list; an AI app that forgot a line would delete it.)
          Does NOT add a product with add-ons picked: the dashboard does.
          Does NOT write the customer's message: edit_order owes it, as for
          the dashboard's edit (none while ORDER_UPDATES_LIVE is off; then
          next_step tells the app to say so).
Related:  services/mcp_owner_orders.py `_run` (preview, then confirm) ·
          docs/MCP.md «The owner server»
History:  Created 26/12/2026 (Sapir 26/12: can the AI agents reach everything)
"""

from __future__ import annotations

from typing import Any, Callable
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.models.product_orders import (
    LINE_NOTE_MAX,
    PRODUCT_ORDER_MAX_LINES,
    PRODUCT_ORDER_MAX_QTY_PER_ITEM,
    ProductOrder,
)
from app.schemas.product_order_buy import OrderLineIn
from app.schemas.product_order_edit import KeptLineIn, OrderEditIn
from app.schemas.product_order_owner_add import FREE_NAME_MAX, FreeLineIn
from app.schemas.product_orders import MAX_MIN_ORDER_AGOROT
from app.services import product_order_update_message as update_message
from app.services.mcp_directory import ToolInputError
from app.services.mcp_owner_orders import (
    _CONFIRM,
    _ORDER_ID,
    _WRITE,
    CUSTOMER_TOLD,
    NOT_TOLD,
    _access,
    _only,
    _order_id,
    _owned_order,
    _run,
    _validated,
    _whole,
)
from app.services.product_order_edit import LINE_GONE_DETAIL, _edit_refused, edit_order
from app.services.product_order_state import Actor

_FIELDS = {"change_lines", "add_products", "add_free_lines", "final_total_agorot"}


class _ChangedLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_id: UUID
    qty: int = Field(..., ge=0, le=PRODUCT_ORDER_MAX_QTY_PER_ITEM)


class _AddedProduct(BaseModel):
    """A menu line, without add-ons: no owner tool lists their ids yet."""

    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    variant_id: UUID | None = None
    qty: int = Field(..., ge=1, le=PRODUCT_ORDER_MAX_QTY_PER_ITEM)
    note: str | None = Field(default=None, max_length=LINE_NOTE_MAX)


class _EditArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    change_lines: list[_ChangedLine] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    add_products: list[_AddedProduct] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    add_free_lines: list[FreeLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    final_total_agorot: int | None = Field(default=None, ge=0, le=MAX_MIN_ORDER_AGOROT)


def _menu_lines(args: _EditArgs) -> list[OrderLineIn]:
    return [OrderLineIn(**line.model_dump()) for line in args.add_products]


def _whole_body(order: ProductOrder, args: _EditArgs) -> OrderEditIn:
    """The dashboard's body: every line that stays, with its quantity."""
    qty = {str(line.id): int(line.qty) for line in order.items}
    changed = {str(line.line_id): line.qty for line in args.change_lines}
    if not changed.keys() <= qty.keys():
        raise _edit_refused(LINE_GONE_DETAIL)
    keep = [
        KeptLineIn(line_id=UUID(line_id), qty=n)
        for line_id, n in {**qty, **changed}.items()
        if n > 0
    ]
    return OrderEditIn(
        # Read now, under the token check: the preview was of these lines.
        seen=[KeptLineIn(line_id=line.id, qty=line.qty) for line in order.items],
        keep=keep,
        items=_menu_lines(args),
        free_items=args.add_free_lines,
        final_total_agorot=args.final_total_agorot,
    )


def _edit_with(
    args: _EditArgs,
) -> Callable[[Session, Any, Actor], ProductOrder]:
    def apply(db: Session, order_id: Any, actor: Actor) -> ProductOrder:
        order = db.get(ProductOrder, order_id)
        if order is None:
            raise _edit_refused(LINE_GONE_DETAIL)
        return edit_order(db, order_id, actor, _whole_body(order, args))

    return apply


def tool_edit_order_items(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _only(arguments, _FIELDS)
    _whole(arguments, "final_total_agorot")
    sent = {k: arguments[k] for k in _FIELDS if arguments.get(k) is not None}
    args: _EditArgs = _validated(_EditArgs, sent)
    if not (args.change_lines or args.add_products or args.add_free_lines):
        raise ToolInputError(
            "Send at least one of change_lines, add_products, add_free_lines."
        )
    ids = [line.line_id for line in args.change_lines]
    if len(set(ids)) != len(ids):
        raise ToolInputError("change_lines names the same line twice")
    # One product and size twice is refused here, before anything is read.
    _validated(OrderEditIn, {"seen": [], "items": _menu_lines(args)})
    # MEH-4467: the site messages only a customer who ordered on it, and about
    # an edit only once ORDER_UPDATES_LIVE is on.
    access = _access(ctx, "business:write")
    order = _owned_order(ctx.db, access, _order_id(arguments))
    told = update_message.ORDER_UPDATES_LIVE and str(order.source) != "owner"
    return _run(
        ctx,
        arguments,
        "edit_items",
        args.model_dump(mode="json"),
        "Change the products in the order",
        _edit_with(args),
        try_first=True,
        effect=CUSTOMER_TOLD if told else NOT_TOLD,
    )


_QTY = {"type": "integer", "minimum": 1, "maximum": PRODUCT_ORDER_MAX_QTY_PER_ITEM}
_UUID = {"type": "string", "maxLength": 36}


def _list_of(description: str, properties: dict[str, Any], required: list[str]) -> Any:
    return {
        "type": "array",
        "maxItems": PRODUCT_ORDER_MAX_LINES,
        "description": description,
        "items": {
            "type": "object",
            "properties": properties,
            "required": required,
            "additionalProperties": False,
        },
    }


ORDER_EDIT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "edit_order_items",
        "title": "Change the products in an order",
        "description": (
            "Change the products of an order that is confirmed or ready: "
            "another quantity, a line off (qty 0), a product added. Lines you "
            "do not name stay as they are, at the price the customer was "
            "quoted. Read get_order first for the line ids. The preview's "
            "order_after shows the new lines and total, and its effect says "
            "if the customer is told. Preview first, then confirm with the "
            "token. For a pending order use propose_order_change."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "order_id": _ORDER_ID,
                "change_lines": _list_of(
                    "Lines already in the order, with their new quantity.",
                    {
                        "line_id": {
                            **_UUID,
                            "description": "items[].line_id from get_order.",
                        },
                        "qty": {
                            **_QTY,
                            "minimum": 0,
                            "description": "The new quantity; 0 takes the line off.",
                        },
                    },
                    ["line_id", "qty"],
                ),
                "add_products": _list_of(
                    "Products from her menu to add, at today's menu price.",
                    {
                        "product_id": {
                            **_UUID,
                            "description": "The id from list_my_products.",
                        },
                        "variant_id": {
                            **_UUID,
                            "description": "products[].sizes[].variant_id, when it has sizes.",
                        },
                        "qty": _QTY,
                        "note": {"type": "string", "maxLength": LINE_NOTE_MAX},
                    },
                    ["product_id", "qty"],
                ),
                "add_free_lines": _list_of(
                    "Things that are not on her menu, at the price she says.",
                    {
                        "name": {"type": "string", "maxLength": FREE_NAME_MAX},
                        "qty": _QTY,
                        "unit_price_agorot": {
                            "type": "integer",
                            "minimum": 0,
                            "maximum": MAX_MIN_ORDER_AGOROT,
                        },
                    },
                    ["name", "qty", "unit_price_agorot"],
                ),
                "final_total_agorot": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": MAX_MIN_ORDER_AGOROT,
                    "description": (
                        "The new final total of the products, before "
                        "delivery. Needed only when the order has a "
                        "final total and the change touches an estimated line."
                    ),
                },
                **_CONFIRM,
            },
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

ORDER_EDIT_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "edit_order_items": tool_edit_order_items,
}
