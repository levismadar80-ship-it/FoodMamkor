# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   mcp_owner_punch_card
Purpose:  «כרטיסייה ללקוחות» in the owner's AI app: read the card and who is
          owed a gift, change its settings, and mark a gift as handed over.
          The two changes are preview, then confirm, like every owner write.
Touches:  producer_order_settings (punch_card_*) and product_orders
          (punch_gift_at), through the dashboard's own save · the rate-limit
          store (the owner tools' shared write budget).
Does NOT: hold a rule of the card (services/product_order_punch.py does), tell
          a customer anything, or take a producer_id.
Related:  app/routers/product_order_punch.py (the same saves) ·
          app/services/mcp_owner_page_writes.py (preview, token, budget) ·
          docs/MCP.md «Owner tools».
History:  Sapir 26/12/2026 (every new feature reaches the AI agents).
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import HTTPException, status

from app.models.product_orders import (
    PUNCH_CARD_MAX_NEEDED,
    PUNCH_CARD_MIN_NEEDED,
    PUNCH_CARD_REWARD_MAX,
    ProductOrder,
)
from app.schemas.product_order_punch import PunchCardIn
from app.services import product_order_punch as punch
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_orders import _ORDER_ID, _access, _order_id, _owned_order
from app.services.mcp_owner_page import _READ
from app.services.mcp_owner_page_writes import (
    _CONFIRM,
    _WRITE,
    _apply,
    _confirm_flag,
    _known_page_args,
    _page_preview,
    _page_token_ok,
    _page_validated,
    _stale,
)
from app.services.product_order_guards import order_settings
from app.utils.clock import israel_iso

_CARD_URL = "producer/dashboard/punch-card"
_ARGS = ("active", "orders_needed", "reward")
MAX_OWED_LISTED = 50


def _card_shown(view: dict[str, Any]) -> dict[str, Any]:
    return {
        "active": view["active"],
        "orders_needed": view["needed"],
        "reward": view["reward"],
    }


def _owed(ctx: Any) -> list[dict[str, Any]]:
    """The customers whose card is full: a name, and the order to mark."""
    db = ctx.db
    producer_id = ctx.session.producer.id
    rules = punch.rules_by_business(db, [producer_id])
    filled = {
        card.filled_by: card.reward
        for card in punch.cards(db, rules).values()
        if card.filled_by is not None
    }
    if not filled:
        return []
    orders = (
        db.query(ProductOrder)
        .filter(ProductOrder.id.in_(filled))
        .order_by(ProductOrder.handed_at)
        .limit(MAX_OWED_LISTED)
        .all()
    )
    return [
        {
            "gift_order_id": str(o.id),
            "customer_name": o.customer_name,
            # What was promised when the card filled, also if she changed it since.
            "reward": filled[o.id],
        }
        for o in orders
    ]


def tool_get_punch_card(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("get_punch_card takes no arguments")
    _access(ctx, "business:read")
    producer_id = ctx.session.producer.id
    view = punch.settings_view(ctx.db, producer_id, order_settings(ctx.db, producer_id))
    return {
        "punch_card": _card_shown(view),
        "counting_since": israel_iso(view["started_at"]),
        "gifts_owed": view["gifts_owed"],
        "waiting_for_gift": _owed(ctx),
        "dashboard_url": site_url(_CARD_URL),
    }


def tool_update_punch_card(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(_ARGS))
    _access(ctx, "business:write")
    args = {arg: arguments[arg] for arg in _ARGS if arg in arguments}
    if not args:
        raise ToolInputError(f"Nothing to change: give one of {', '.join(_ARGS)}.")
    db = ctx.db
    producer = ctx.session.producer
    tool = "update_punch_card"
    before = _card_shown(
        punch.settings_view(db, producer.id, order_settings(db, producer.id))
    )
    after = {**before, **args}
    body: PunchCardIn = _page_validated(
        PunchCardIn,
        {
            "active": after["active"],
            "needed": after["orders_needed"],
            "reward": after["reward"],
        },
    )
    after = {
        "active": body.active,
        "orders_needed": body.needed,
        "reward": body.reward,
    }
    if not _confirm_flag(arguments):
        return _page_preview(
            ctx,
            tool,
            "Change the punch card her repeat customers see",
            args,
            before,
            after,
        )
    if not _page_token_ok(ctx, tool, args, before, arguments.get("confirm_token")):
        db.rollback()
        raise _stale()

    def still(view: dict[str, Any]) -> None:
        # The gift's text was checked before the lock, so look again under it.
        if _card_shown(view) != before:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail=str(_stale())
            )

    saved = _apply(
        ctx,
        arguments.get("confirm_token"),
        lambda tasks: punch.save_card(
            db, tasks, producer, ctx.session.user, body, still
        ),
        # The dashboard's own limit: each try with a new text is an AI check.
        attempts=(tool, "30/hour"),
    )
    return {
        "preview": False,
        "applied": True,
        "action": "Change the punch card her repeat customers see",
        "punch_card": _card_shown(saved),
        "dashboard_url": site_url(_CARD_URL),
    }


def tool_mark_punch_gift(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"order_id", "given"})
    access = _access(ctx, "business:write")
    given = arguments.get("given", True)
    if not isinstance(given, bool):
        raise ToolInputError("given must be true or false")
    db = ctx.db
    order = _owned_order(db, access, _order_id(arguments))
    tool = "mark_punch_gift"
    args = {"order_id": str(order.id), "given": given}
    before = {"given": order.punch_gift_at is not None}
    action = (
        "Mark the punch card gift as handed over"
        if given
        else "Take back the gift mark"
    )
    if not _confirm_flag(arguments):
        # Whose card it is goes in its own field, never inside a sentence:
        # mcp_customer_details.py hides names by field.
        preview = _page_preview(ctx, tool, action, args, before, {"given": given})
        return {**preview, "customer_name": order.customer_name}
    if not _page_token_ok(ctx, tool, args, before, arguments.get("confirm_token")):
        db.rollback()
        raise _stale()

    def save(_tasks: Any) -> ProductOrder:
        punch.set_gift_given(db, order, given)
        db.commit()
        return order

    _apply(ctx, arguments.get("confirm_token"), save)
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "given": given,
        "dashboard_url": site_url("producer/dashboard/orders"),
    }


PUNCH_CARD_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_punch_card",
        "title": "Punch card for repeat customers",
        "description": (
            "Her punch card (כרטיסייה): whether it is on, after how many orders "
            "a customer gets the gift, what the gift is, and which customers "
            "have a full card and still wait for it."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "update_punch_card",
        "title": "Change the punch card",
        "description": (
            "Switch the punch card on or off, or change how many orders fill it "
            "and what the gift is; what is not sent stays as saved. Each site "
            "order she marks as handed over is one stamp, one a day for a "
            "customer. While it is on, the number of orders can only go down. "
            "Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "active": {
                    "type": "boolean",
                    "description": "On: customers see the card and collect stamps.",
                },
                "orders_needed": {
                    "type": "integer",
                    "minimum": PUNCH_CARD_MIN_NEEDED,
                    "maximum": PUNCH_CARD_MAX_NEEDED,
                    "description": "How many orders fill a card.",
                },
                "reward": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": PUNCH_CARD_REWARD_MAX,
                    "description": (
                        "What the customer gets, in Hebrew, e.g. «לחם מחמצת במתנה»."
                    ),
                },
                **_CONFIRM,
            },
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "idempotentHint": True},
    },
    {
        "name": "mark_punch_gift",
        "title": "Mark a punch card gift as handed over",
        "description": (
            "Record that a customer got the gift for a full card; her next card "
            "starts. order_id is the gift_order_id from get_punch_card or from "
            "an order's punch_card. given=false takes a mistaken mark back. "
            "Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "order_id": _ORDER_ID,
                "given": {
                    "type": "boolean",
                    "description": "Default true. false takes the mark back.",
                },
                **_CONFIRM,
            },
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "idempotentHint": True},
    },
]

PUNCH_CARD_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_punch_card": tool_get_punch_card,
    "update_punch_card": tool_update_punch_card,
    "mark_punch_gift": tool_mark_punch_gift,
}
