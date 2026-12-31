# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (add an order PR)
"""
Module:   mcp_owner_order_add
Purpose:  Owner MCP tool add_order: an order she took by phone, WhatsApp or at
          the stall goes on her orders list, as «הוספת הזמנה» in the dashboard.
Touches:  product_orders, only through services/product_order_create
          (check_order for the preview, create_order for the confirm), with
          every check the dashboard's form runs.
Does NOT: write to the customer (the site never does for an order the business
          added), repeat her name, phone or address in an answer (the owner
          gave them; an answer never carries them), or declare a customer's
          age: an order with alcohol is added in the dashboard.
Related:  routers/product_order_owner_add.py (the same move) ·
          services/mcp_customer_orders.py send_order (the same
          one-order-per-confirm key) · docs/MCP.md «Owner tools».
History:  Sapir 26/12/2026: what the dashboard can do, her AI assistant can do
          too (refs MEH-2109).
"""

from __future__ import annotations

import logging
import uuid
from typing import TYPE_CHECKING, Any, Callable

from fastapi import HTTPException

from app.api_errors import detail_text
from app.models.product_orders import (
    LINE_NOTE_MAX,
    PRODUCT_ORDER_MAX_LINES,
    PRODUCT_ORDER_MAX_QTY_PER_ITEM,
    ProductOrder,
)
from app.schemas.product_order_buy import MAX_LINE_OPTIONS
from app.schemas.product_order_owner_add import FREE_NAME_MAX, OwnerOrderCreateIn
from app.schemas.product_orders import MAX_MIN_ORDER_AGOROT
from app.services import mcp_confirm_token as confirm_token
from app.services.mcp_customer_orders import _no_nul, _preview_lines
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_orders import _slot_rows
from app.services.mcp_owner_orders import _CONFIRM, _NOTE, _ORDERS_URL, _PURPOSE
from app.services.mcp_owner_orders import _WRITE, _access, _aware_slot, _iso_time
from app.services.mcp_owner_orders import _handover_hhmm, _hhmm_text, _known
from app.services.mcp_owner_orders import _order_detail, _shekels, _validated
from app.services.mcp_owner_page_writes import _attempt_ok, _confirm_flag, _stale
from app.services.product_order_create import Checked, check_order, create_order
from app.services.product_order_guards import order_settings
from app.services.product_order_menu import takes_orders
from app.services.product_order_menu_view import menu_body
from app.services.product_order_state import Actor
from app.utils.clock import utc_now

if TYPE_CHECKING:  # it imports this module
    from app.services.mcp_owner_tools import OwnerContext

logger = logging.getLogger(__name__)

# The dashboard form's own limit (routers/product_order_owner_add.py).
_ATTEMPTS = "60/hour"
_KEY_NAMESPACE = uuid.UUID("5d0c3f61-9a1e-4c55-8f0e-2109c0ffee02")
_ORDER_KEYS = frozenset(
    {
        "items",
        "free_items",
        "fulfilment",
        "slot_start",
        "pickup_location_id",
        "delivery_zone_name",
        "customer_name",
        "phone",
        "delivery_city",
        "delivery_address",
        "note",
    }
)
_NOT_TOLD = (
    "The order is added as confirmed. The site does not write to the customer: "
    "she tells them herself."
)
_HOUR_NEEDED = (
    "This time is a whole day, and the hour is agreed with the customer. Ask her "
    "which hour they agreed on, and call again with it as handover_from (HH:MM)."
)
_READ_BACK = (
    "Read back the customer's name, phone, address and notes as you sent "
    "them: they are not in this answer, and she must be able to catch a mistake."
)


def _refuse_nul(value: Any, key: str = "text") -> None:
    if isinstance(value, str):
        _no_nul(value, key)
    elif isinstance(value, dict):
        for name, inner in value.items():
            _refuse_nul(inner, str(name))
    elif isinstance(value, list):
        for inner in value:
            _refuse_nul(inner, key)


def _open_times(ctx: Any, fulfilment: Any) -> dict[str, Any]:
    """No slot was given: the free times, to choose one with her."""
    producer = ctx.session.producer
    row = order_settings(ctx.db, producer.id)
    if row is None or not takes_orders(producer, row):
        raise ToolInputError(
            "Her page does not take orders now. See get_order_settings."
        )
    menu = menu_body(ctx.db, producer, row, utc_now())
    points = {str(p["id"]): p for p in menu["pickup_points"]}
    # Hers alone first: the list is cut, and pickups must not crowd out deliveries.
    fitting = [one for one in menu["slots"] if one["fulfilment"] == fulfilment]
    slots = _slot_rows(fitting, points)
    return {
        "preview": False,
        "applied": False,
        "slots": slots,
        "later_slots": len(fitting) - len(slots),
        "next_step": (
            "Nothing was added. Choose the time with her from slots, and call "
            "again with its start as slot_start. later_slots counts free "
            "times after these: for a time she names that is not listed, try "
            "it, and the preview says if it is free."
        ),
        "dashboard_url": site_url(_ORDERS_URL),
    }


def _phone_order_body(
    ctx: Any, arguments: dict[str, Any], key: uuid.UUID
) -> OwnerOrderCreateIn:
    given = {
        k: arguments[k] for k in sorted(_ORDER_KEYS) if arguments.get(k) is not None
    }
    _refuse_nul(given)
    _aware_slot(given.get("slot_start"))
    body: OwnerOrderCreateIn = _validated(
        OwnerOrderCreateIn,
        {
            **given,
            "handover_from": _handover_hhmm(arguments, "handover_from"),
            "producer_id": ctx.session.producer.id,
            "idempotency_key": key,
        },
    )
    return body


def _as_tool_error(ctx: Any, exc: HTTPException) -> ToolInputError:
    ctx.db.rollback()
    return ToolInputError(detail_text(exc.detail))


def _checked_order(ctx: Any, body: OwnerOrderCreateIn, actor: Actor) -> Checked:
    try:
        checked = check_order(
            ctx.db, body, ctx.session.user, owner=actor, free_items=body.free_items
        )
    except HTTPException as exc:
        raise _as_tool_error(ctx, exc) from None
    # The order is born confirmed, so a day with no hour needs one now.
    if checked.time_coordinated and body.handover_from is None:
        raise ToolInputError(_HOUR_NEEDED)
    return checked


def _is_estimate(checked: Checked) -> bool:
    return any(line["price_is_estimate"] for line in _preview_lines(checked))


def _her_yes_covers(body: OwnerOrderCreateIn, checked: Checked) -> list[Any]:
    """What her yes covers: the whole order and the price she was shown."""
    return [
        "add_order",
        body.model_dump(mode="json", exclude={"idempotency_key"}),
        checked.subtotal_agorot,
        checked.delivery_fee_agorot,
        _is_estimate(checked),
    ]


def _order_preview(
    body: OwnerOrderCreateIn, checked: Checked, token: str
) -> dict[str, Any]:
    return {
        "preview": True,
        "applied": False,
        "action": "Add an order she took herself",
        "fulfilment": body.fulfilment,
        "slot_start": _iso_time(checked.slot_start),
        "slot_end": _iso_time(checked.slot_end),
        "time_coordinated": checked.time_coordinated,
        "handover_from": (
            _hhmm_text(body.handover_from) if checked.time_coordinated else None
        ),
        "place": checked.place_label,
        "items": _preview_lines(checked),
        "goods": _shekels(checked.subtotal_agorot),
        "delivery_fee": _shekels(checked.delivery_fee_agorot),
        "total": _shekels(checked.subtotal_agorot + checked.delivery_fee_agorot),
        "total_is_estimate": _is_estimate(checked),
        "effect": f"{_NOT_TOLD} {_READ_BACK}",
        "confirm_token": token,
        "next_step": (
            "Show the owner this order in her language. "
            f"{_READ_BACK} Only if she says yes, call this tool again with the same "
            f"arguments, confirm=true and this confirm_token. {_NOT_TOLD}"
        ),
    }


def _added_with(ctx: OwnerContext, key: uuid.UUID) -> ProductOrder | None:
    return (
        ctx.db.query(ProductOrder)
        .filter(
            ProductOrder.idempotency_key == str(key),
            ProductOrder.producer_id == ctx.session.producer.id,
        )
        .first()
    )


def _added(order: ProductOrder, already: bool) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": not already,
        "already_applied": already,
        "action": "Add an order she took herself",
        "order": _order_detail(order),
        "dashboard_url": site_url(_ORDERS_URL),
        "next_step": (
            "This confirmation was already used: no new order was added. The "
            "order it added is shown as it is now. For another order, call "
            "without confirm."
            if already
            else _NOT_TOLD
        ),
    }


def _add(
    ctx: Any, arguments: dict[str, Any], actor: Actor, key: uuid.UUID, token: str
) -> dict[str, Any]:
    # Checked under a throwaway key: the real one may be another press of the
    # same button, committed a moment ago, and create_order answers that.
    body = _phone_order_body(ctx, arguments, uuid.uuid4())
    checked = _checked_order(ctx, body, actor)
    grant_id = ctx.session.grant.id
    if not confirm_token.valid(
        _PURPOSE, grant_id, _her_yes_covers(body, checked), token
    ):
        raise _stale()
    try:
        created = create_order(
            ctx.db,
            body.model_copy(update={"idempotency_key": key}),
            ctx.session.user,
            owner=actor,
            free_items=body.free_items,
            handover=body.handover_from,
            agreed=(checked.subtotal_agorot, checked.delivery_fee_agorot),
        )
    except HTTPException as exc:
        raise _as_tool_error(ctx, exc) from None
    except Exception:
        ctx.db.rollback()
        logger.exception("owner MCP add_order failed")
        raise ToolInputError(
            "The order could not be added, and nothing was changed. Try again, "
            "or add it in the dashboard."
        ) from None
    ctx.db.refresh(created.order)
    return _added(created.order, already=created.replayed)


def tool_add_order(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(
        arguments,
        set(_ORDER_KEYS | {"handover_from", "confirm", "confirm_token"}),
    )
    access = _access(ctx, "business:write")
    confirm = _confirm_flag(arguments)
    if arguments.get("slot_start") is None:
        return _open_times(ctx, arguments.get("fulfilment"))
    actor = Actor("business", access.user.id)
    grant_id = ctx.session.grant.id
    if not confirm:
        body = _phone_order_body(ctx, arguments, uuid.uuid4())
        checked = _checked_order(ctx, body, actor)
        token = confirm_token.issue(_PURPOSE, grant_id, _her_yes_covers(body, checked))
        return _order_preview(body, checked, token)
    token = str(arguments.get("confirm_token"))
    # One token makes one order: a retry after a lost answer finds it by its
    # key. Looked up before the checks, which the order itself may now fail
    # (it took the last loaf of the day), and again when they refuse.
    key = uuid.uuid5(_KEY_NAMESPACE, f"{grant_id}:{token}")
    earlier = _added_with(ctx, key)
    if earlier is not None:
        return _added(earlier, already=True)
    if not _attempt_ok(("add_order", _ATTEMPTS), ctx.session.producer.id):
        raise ToolInputError("Too many orders added this hour. Try later.")
    try:
        return _add(ctx, arguments, actor, key, token)
    except ToolInputError:
        earlier = _added_with(ctx, key)
        if earlier is None:
            raise
        return _added(earlier, already=True)


_ID = {"type": "string", "maxLength": 36}
_QTY = {"type": "integer", "minimum": 1, "maximum": PRODUCT_ORDER_MAX_QTY_PER_ITEM}

ORDER_ADD_TOOLS: list[dict[str, Any]] = [
    {
        "name": "add_order",
        "title": "Add an order she took",
        "description": (
            "An order she took by phone, WhatsApp or at the stall: put it on "
            "her orders list, already confirmed. Leave slot_start out to get "
            "the free times first. Her minimum order does not apply. An order "
            "with alcohol is added in the dashboard. Take the customer's name "
            "and phone from her; never guess them. Preview first, then confirm "
            "with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "items": {
                    "type": "array",
                    "maxItems": PRODUCT_ORDER_MAX_LINES,
                    "description": "Products from her page.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "product_id": {
                                **_ID,
                                "description": "From list_my_products.",
                            },
                            "variant_id": {
                                **_ID,
                                "description": "The size, from get_product_settings.",
                            },
                            "option_ids": {
                                "type": "array",
                                "maxItems": MAX_LINE_OPTIONS,
                                "items": _ID,
                                "description": "Add-ons for one unit, from list_addon_groups.",
                            },
                            "qty": _QTY,
                            "note": {"type": "string", "maxLength": LINE_NOTE_MAX},
                        },
                        "required": ["product_id", "qty"],
                        "additionalProperties": False,
                    },
                },
                "free_items": {
                    "type": "array",
                    "maxItems": PRODUCT_ORDER_MAX_LINES,
                    "description": "Things not on her page, with the price she says.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string", "maxLength": FREE_NAME_MAX},
                            "qty": _QTY,
                            "unit_price_agorot": {
                                "type": "integer",
                                "minimum": 0,
                                "maximum": MAX_MIN_ORDER_AGOROT,
                            },
                        },
                        "required": ["name", "qty", "unit_price_agorot"],
                        "additionalProperties": False,
                    },
                },
                "fulfilment": {
                    "type": "string",
                    "enum": ["pickup", "delivery", "shipping"],
                },
                "slot_start": {
                    "type": "string",
                    "maxLength": 40,
                    "description": "A start from slots, as is.",
                },
                "handover_from": {
                    "type": "string",
                    "maxLength": 5,
                    "description": (
                        "Required when the slot is a whole day (the tool says "
                        "so when it is missing): the hour she agreed with the "
                        "customer, HH:MM Israel time. Ignored otherwise."
                    ),
                },
                "pickup_location_id": {
                    **_ID,
                    "description": "From the same slot, when it has one.",
                },
                "delivery_zone_name": {
                    "type": "string",
                    "maxLength": 40,
                    "description": "delivery_zone of the same slot, when it has one.",
                },
                "customer_name": {"type": "string", "maxLength": 200},
                "phone": {"type": "string", "maxLength": 20},
                "delivery_city": {
                    "type": "string",
                    "maxLength": 100,
                    "description": "Delivery and shipping only.",
                },
                "delivery_address": {
                    "type": "string",
                    "maxLength": 300,
                    "description": "Delivery and shipping only.",
                },
                "note": {**_NOTE, "description": "What the customer asked for."},
                **_CONFIRM,
            },
            "required": ["fulfilment", "customer_name", "phone"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "openWorldHint": False},
    },
]

ORDER_ADD_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "add_order": tool_add_order,
}
