# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner order-status tools PR)
"""
Module:   mcp_owner_order_status
Purpose:  Owner MCP tools for an order's life after it was confirmed: one tool
          for every status mark of the order card (ready, handed over, paid,
          did not come, cancelled, weekly repeat stopped), and «נגמר» for a
          day, which takes a product off every open order of that day.
Touches:  product_orders, their items and events, products.in_stock, only
          through the dashboard's own moves (services/product_order_actions.py,
          product_order_paid.py, product_order_repeat.py,
          product_order_sold_out.py), which queue the customer's messages.
Does NOT: confirm, decline or change an order (services/mcp_owner_orders.py),
          move money, record a partial payment (mcp_owner_payments.py), or show a customer's phone,
          address or pickup code.
Related:  services/mcp_owner_orders.py `_run` (preview, token, locks) ·
          app/routers/product_order_business.py (the same moves) ·
          docs/MCP.md «Owner tools».
History:  Sapir 26/12/2026: what the dashboard can do, her AI assistant can do
          too (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import pricing
from app.api_errors import detail_text
from app.models.models import Product
from app.models.product_orders import ProductOrder
from app.schemas.product_order_buy import HandedIn, NoteIn, TrackingIn
from app.schemas.product_order_sold_out import SoldOutIn
from app.services import product_order_actions as actions
from app.services import product_order_handed_message as handed_message
from app.services import product_order_sold_out as sold_out
from app.services import product_order_update_message as update_message
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_orders import _CONFIRM, _NOTE, _ORDER_ID, _WRITE
from app.services.mcp_owner_orders import _ORDERS_URL, _access, _known, _only
from app.services.mcp_owner_orders import _iso_time, _order_id, _order_summary
from app.services.mcp_owner_orders import _owned_order, _run, _validated
from app.services.mcp_owner_page_writes import _apply, _confirm_flag, _page_preview
from app.services.mcp_owner_page_writes import _page_token_ok, _stale
from app.services.product_order_paid import PAYABLE_STATUSES, set_order_paid
from app.services.product_order_parcel import is_parcel, set_tracking
from app.services.product_order_repeat import stop_repeat
from app.services.product_order_state import (
    READY_NOT_FOR_DELIVERY_DETAIL,
    TRANSITIONS,
    Actor,
)

_TOLD = "The customer is told as soon as it is applied."
# product_order_outbox.on_status: the site writes to nobody about an order the
# owner added herself.
_OWN_ORDER = "She added this order herself, so the site does not write to the customer: she should tell them."
_RECORD = "Her own record: no money moves, and the customer is not told."
_ACTIONS: dict[str, str] = {
    "ready": "Mark the order ready for pickup",
    "handed": "Mark the order handed over",
    "tracking": "Set the parcel's tracking number",
    "paid": "Mark the order paid",
    "unpaid": "Take back the paid mark",
    "no_show": "Mark that the customer did not come",
    "undo_no_show": "Take back the did-not-come mark",
    "cancel": "Cancel the order",
    "stop_repeat": "Stop the weekly repeat of this order",
}


def _after_handing_over(order: ProductOrder) -> str:
    asked = (
        " The customer may be asked for a review"
        if handed_message.REVIEW_WHATSAPP_LIVE
        else " A customer with an account may be asked for a review by email"
    )
    if not is_parcel(order):
        return f"{asked} a day later."
    told = (
        " The customer is told that the parcel is on its way."
        if handed_message.SHIPPED_MESSAGES_LIVE
        else " The customer is not told that the parcel left."
    )
    return f"{told}{asked} once the parcel should have arrived."


def _effect(order: ProductOrder, action: str) -> str:
    """What applying the mark does beyond the mark itself, for this order."""
    hers = str(order.source) == "owner"
    told = _OWN_ORDER if hers else _TOLD
    if action == "no_show":
        text = "This closes the order."
        if hers:
            return text
        if pricing.BUYER_REPORTS_OPEN:
            text += " A customer with an account is asked by email if it is true."
        else:
            text += " The customer is not told."
        return text + (
            " Two such marks within 90 days stop that phone number from "
            "ordering, so be sure she means this order."
        )
    return {
        "ready": told,
        "handed": "This closes the order."
        + ("" if hers else _after_handing_over(order)),
        "tracking": "The customer sees it on the order page. No message is sent.",
        "paid": _RECORD,
        "unpaid": _RECORD,
        "undo_no_show": "The order opens again. The customer is not told.",
        "cancel": f"{told} It cannot be undone.",
        "stop_repeat": "No new weekly order is made; orders already made stay. "
        "A customer with an account is told by email.",
    }[action]


_STATUS_OF = {
    "ready": "ready",
    "handed": "handed",
    "no_show": "no_show",
    "cancel": "cancelled",
}


def _refuse_impossible(order: ProductOrder, action: str) -> None:
    """Say at the preview what the move would refuse at the confirm, so she is
    not asked to approve something that cannot happen. The move checks again."""
    now = str(order.status)
    target = _STATUS_OF.get(action)
    if target is not None and "business" not in TRANSITIONS[now].get(
        target, frozenset()
    ):
        hint = " Use decline_order." if (now, action) == ("pending", "cancel") else ""
        raise ToolInputError(f"An order that is {now} cannot be marked {action}.{hint}")
    if action == "ready" and str(order.fulfilment) in ("delivery", "shipping"):
        raise ToolInputError(detail_text(READY_NOT_FOR_DELIVERY_DETAIL))
    if action == "no_show":
        try:
            actions.check_no_show(order)
        except HTTPException as exc:
            raise ToolInputError(detail_text(exc.detail)) from None
    if action == "undo_no_show" and now != "no_show":
        raise ToolInputError("This order is not marked as did-not-come.")
    if action == "paid" and now not in PAYABLE_STATUSES:
        raise ToolInputError(f"An order that is {now} cannot be marked paid.")
    if action == "tracking" and not (is_parcel(order) and now == "handed"):
        raise ToolInputError("Only a parcel that already left has a tracking number.")
    if action == "stop_repeat" and (
        order.repeat is None or order.repeat.state != "active"
    ):
        raise ToolInputError("This order has no active weekly repeat.")


def _stopped_repeat(db: Session, order_id: Any) -> ProductOrder:
    order = actions.lock_order(db, order_id)
    stop_repeat(db, order, "business")
    return order


def update_order_status(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _only(arguments, {"action", "note", "pickup_code", "tracking_number"})
    access = _access(ctx, "business:write")
    action = arguments.get("action")
    if not isinstance(action, str) or action not in _ACTIONS:
        raise ToolInputError(f"action must be one of {', '.join(_ACTIONS)}")
    args: dict[str, Any] = {"action": action}
    if arguments.get("note") is not None:
        if action != "cancel":
            raise ToolInputError("note goes only with cancel")
        args["note"] = _validated(NoteIn, {"note": arguments["note"]}).note
    if arguments.get("pickup_code") is not None:
        if action != "handed":
            raise ToolInputError("pickup_code goes only with handed")
        code = _validated(HandedIn, {"pickup_code": arguments["pickup_code"]})
        args["pickup_code"] = code.pickup_code
    if arguments.get("tracking_number") is not None:
        if action not in ("handed", "tracking"):
            raise ToolInputError("tracking_number goes only with handed or tracking")
        given = {"tracking_number": arguments["tracking_number"]}
        args["tracking_number"] = _validated(TrackingIn, given).tracking_number
    elif action == "tracking":
        raise ToolInputError("tracking needs a tracking_number")
    order = _owned_order(ctx.db, access, _order_id(arguments))
    if not arguments.get("confirm"):
        _refuse_impossible(order, action)
    effect = _effect(order, action)
    note = args.get("note")
    moves: dict[str, Callable[[Session, Any, Actor], ProductOrder]] = {
        "ready": lambda db, oid, actor: actions.business_simple_move(
            db, oid, actor, "ready", None
        ),
        "cancel": lambda db, oid, actor: actions.business_simple_move(
            db, oid, actor, "cancelled", note
        ),
        "handed": lambda db, oid, actor: actions.business_hand_over(
            db, oid, actor, args.get("pickup_code"), args.get("tracking_number")
        ),
        "tracking": lambda db, oid, _actor: set_tracking(
            db, oid, args["tracking_number"]
        ),
        "no_show": actions.business_no_show,
        "undo_no_show": actions.business_undo_no_show,
        "paid": lambda db, oid, _actor: set_order_paid(db, oid, True),
        "unpaid": lambda db, oid, _actor: set_order_paid(db, oid, False),
        "stop_repeat": lambda db, oid, _actor: _stopped_repeat(db, oid),
    }
    done = _run(
        ctx,
        arguments,
        f"status:{action}",
        args,
        _ACTIONS[action],
        moves[action],
        effect=effect,
    )
    # Its own field, not only in next_step: the dashboard assistant replaces
    # next_step with its own, and must still tell her this.
    return {**done, "effect": effect}


# ------------------------------------------------------ sold_out_for_day

# The orders a preview lists, the closed ones first; the counts cover them all.
_SHOWN_MAX = 20
_VERDICTS = ("closed", "asked", "skipped", "changed")
_STAYS_OUT = (
    "The product stays out of stock on her page, on every day, until "
    "update_product sets in_stock=true."
)
_NOT_TOLD = (
    "The site does not write to the customers of changed orders: suggest that "
    "she writes to them from the order's card."
)


def _order_effect(order: ProductOrder, verdict: str) -> str:
    if verdict == "closed":
        told = _OWN_ORDER if str(order.source) == "owner" else _TOLD
        return f"It held only this product, so it is closed. {told}"
    if verdict == "asked":
        return (
            "Left as it is: this customer asked to be spoken to before a product "
            "is taken off. The owner calls them, then handles it on the order's card."
        )
    if verdict == "skipped":
        return "Left as it is; the owner handles it on the order's card."
    # An order still waiting: what is left is in the message that approves it.
    if not update_message.ORDER_UPDATES_LIVE:
        told = "The customer is not told."
    elif str(order.source) == "owner":
        told = _OWN_ORDER
    elif str(order.status) == "pending":
        told = "The customer is told once it is confirmed."
    else:
        told = _TOLD
    return f"The product comes off it and the total goes down. {told}"


_BRIEF = (
    "id",
    "status_text",
    "fulfilment",
    "slot_start",
    "time_coordinated",
    "agreed_start",
    "customer_name",
    "items",
    "total",
)


def _brief(order: ProductOrder) -> dict[str, Any]:
    full = _order_summary(order)
    return {key: full[key] for key in _BRIEF}


def _planned(ctx: Any, body: SoldOutIn) -> tuple[Product, list[tuple[Any, str]]]:
    producer_id = ctx.session.producer.id
    product = (
        ctx.db.query(Product)
        .filter(Product.id == body.product_id, Product.producer_id == producer_id)
        .first()
    )
    if product is None:
        raise ToolInputError("No such product on your page; see list_my_products.")
    return product, sold_out.plan_for_day(
        ctx.db, producer_id, body.product_id, body.day
    )


def _bound_plan(product: Product, plan: list[tuple[Any, str]]) -> list[Any]:
    return [
        bool(product.in_stock),
        [[str(o.id), verdict, _iso_time(o.updated_at)] for o, verdict in plan],
    ]


def tool_sold_out_for_day(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, {"product_id", "day", "confirm", "confirm_token"})
    access = _access(ctx, "business:write")
    body = _validated(
        SoldOutIn,
        {"product_id": arguments.get("product_id"), "day": arguments.get("day")},
    )
    try:
        sold_out.check_day(body.day)
    except HTTPException as exc:
        raise ToolInputError(detail_text(exc.detail)) from None
    args = {"product_id": str(body.product_id), "day": body.day.isoformat()}
    if not _confirm_flag(arguments):
        product, plan = _planned(ctx, body)
        preview = _page_preview(
            ctx,
            "sold_out_for_day",
            f"Mark {product.name} sold out for {body.day.isoformat()}",
            args,
            {"in_stock": bool(product.in_stock)},
            {"in_stock": False},
            bound=_bound_plan(product, plan),
        )
        ranked = sorted(plan, key=lambda row: _VERDICTS.index(row[1]))
        return {
            **preview,
            "effect": _STAYS_OUT,
            "counts": {
                verdict: sum(1 for _, v in plan if v == verdict)
                for verdict in _VERDICTS
            },
            "orders": [
                {**_brief(o), "effect": _order_effect(o, verdict)}
                for o, verdict in ranked[:_SHOWN_MAX]
            ],
            "not_shown": max(0, len(plan) - _SHOWN_MAX),
            "next_step": (
                "Show the owner the product, the counts, every order here with "
                "its effect, and how many are not shown, in her language. Only "
                "if she says yes, call this tool again with the same arguments, "
                "confirm=true and this confirm_token."
            ),
        }
    token = arguments.get("confirm_token")
    # The business row is what order creation locks, so no order is added
    # between the check and the change.
    actions.lock_business(ctx.db, access.producer_id)
    ctx.db.expire_all()
    product, plan = _planned(ctx, body)
    if not _page_token_ok(
        ctx, "sold_out_for_day", args, _bound_plan(product, plan), token
    ):
        ctx.db.rollback()
        raise _stale()
    actor = Actor("business", access.user.id)  # type: ignore[arg-type]

    def save(_tasks: Any) -> sold_out.SoldOutResult:
        done = sold_out.sold_out_for_day(
            ctx.db,
            access.producer_id,
            body.product_id,
            body.day,
            actor,
            mark_product=True,
        )
        ctx.db.commit()
        return done

    result = _apply(ctx, token, save)
    return {
        "preview": False,
        "applied": True,
        "action": f"Marked sold out for {body.day.isoformat()}",
        "effect": _STAYS_OUT,
        "counts": {
            "closed": len(result.closed),
            "asked": len(result.asked),
            "skipped": result.skipped,
            "changed": len(result.changed),
        },
        "orders": [
            {**_brief(o), "effect": _order_effect(o, verdict)}
            for verdict, rows in (
                ("closed", result.closed),
                ("asked", result.asked),
                ("changed", result.changed),
            )
            for o in rows
        ][:_SHOWN_MAX],
        "not_shown": max(
            0,
            len(result.closed) + len(result.asked) + len(result.changed) - _SHOWN_MAX,
        ),
        "note": _NOT_TOLD
        if result.changed and not update_message.ORDER_UPDATES_LIVE
        else None,
        "dashboard_url": site_url(_ORDERS_URL),
    }


ORDER_STATUS_TOOLS: list[dict[str, Any]] = [
    {
        "name": "update_order_status",
        "title": "Update an order's status",
        "description": (
            "One mark on one order: ready (for pickup), handed (over, "
            "delivered, or a parcel that left), tracking (the number of a parcel "
            "that left), paid / unpaid, no_show (the customer did not come, only "
            "after the agreed time) / undo_no_show, cancel (a confirmed order; a "
            "pending one is decline_order), stop_repeat (no more weekly orders "
            "from it). Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "order_id": _ORDER_ID,
                "action": {"type": "string", "enum": list(_ACTIONS)},
                "note": {
                    **_NOTE,
                    "description": "With cancel only: why, in Hebrew. The customer reads it.",
                },
                "pickup_code": {
                    "type": "string",
                    "maxLength": 4,
                    "description": "With handed only, optional: the 4 digits the customer said. Never guess it.",
                },
                "tracking_number": {
                    "type": "string",
                    "maxLength": 60,
                    "description": 'Parcels only, with handed (optional) or tracking. As the carrier wrote it; "" takes it off.',
                },
                **_CONFIRM,
            },
            "required": ["order_id", "action"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "sold_out_for_day",
        "title": "A product ran out for a day",
        "description": (
            "A product ran out: take it off every open order of one day (an "
            "order with nothing else is closed) and mark "
            "it out of stock. With no orders to fix, update_product in_stock is "
            "enough. Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "product_id": {
                    "type": "string",
                    "maxLength": 36,
                    "description": "The product's id, from list_my_products.",
                },
                "day": {
                    "type": "string",
                    "maxLength": 10,
                    "description": "The orders' day, YYYY-MM-DD, Israel time: today or later.",
                },
                **_CONFIRM,
            },
            "required": ["product_id", "day"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

ORDER_STATUS_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "update_order_status": update_order_status,
    "sold_out_for_day": tool_sold_out_for_day,
}
