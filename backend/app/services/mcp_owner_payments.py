# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (record a payment PR)
"""
Module:   mcp_owner_payments
Purpose:  Owner MCP tool record_payment: she got a deposit or the balance of an
          order, and her assistant writes it down, as the order card does.
Touches:  product_order_payments and product_orders.paid_at, only through
          services/product_order_payments.add_payment.
Does NOT: move money or tell the customer (it is her own record), or delete a
          payment (the order card does).
Related:  services/mcp_owner_orders.py `_run` (preview, token, locks) ·
          routers/product_order_payments.py (the same move) · docs/MCP.md
          «Owner tools».
History:  Sapir 26/12/2026: what the dashboard can do, her AI assistant can do
          too (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable, get_args

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import detail_text
from app.models.product_order_payments import (
    MAX_PAYMENT_AGOROT,
    MAX_PAYMENTS_PER_ORDER,
)
from app.models.product_orders import ProductOrder
from app.schemas.product_order_payments import OrderPaymentIn, PaymentMethod
from app.services.mcp_directory import ToolInputError
from app.services.mcp_owner_orders import _CONFIRM, _ORDER_ID, _WRITE
from app.services.mcp_owner_orders import (
    _access,
    _only,
    _order_detail,
    _order_id,
    _owned_order,
)
from app.services.mcp_owner_orders import _run, _shekels, _validated, _whole
from app.services.mcp_owner_page_writes import _attempt_ok, _spend_token
from app.services.mcp_owner_page_writes import _token_unspent
from app.services.product_order_paid import NOT_PAYABLE_DETAIL, PAYABLE_STATUSES
from app.services.product_order_facts import to_pay_agorot
from app.services.product_order_payments import (
    FUTURE_DAY_DETAIL,
    TOO_MANY_DETAIL,
    add_payment,
    payments_by_order,
)
from app.services.product_order_state import Actor
from app.utils.clock import israel_today

# The order card's own limit (routers/product_order_payments.py).
_ATTEMPTS = "240/hour"
_READ_BACK = "Say which order it is: its time, items and total."
_RECORD = "Her own record: no money moves, and the customer is not told."
_CHANGED = (
    "A payment was recorded on this order after the preview. Read the order "
    "again and show her a new preview before recording another."
)


def _paid_so_far(db: Session, order_id: Any) -> tuple[int, int]:
    """(how many payments the order has, their sum in agorot)."""
    rows = payments_by_order(db, [order_id]).get(str(order_id), [])
    return len(rows), sum(row["amount_agorot"] for row in rows)


def _refuse_unrecordable(order: ProductOrder, body: OrderPaymentIn, count: int) -> None:
    """Say at the preview what add_payment would refuse at the confirm."""
    detail = None
    if order.status not in PAYABLE_STATUSES:
        detail = NOT_PAYABLE_DETAIL
    elif body.paid_on is not None and body.paid_on > israel_today():
        detail = FUTURE_DAY_DETAIL
    elif count >= MAX_PAYMENTS_PER_ORDER:
        detail = TOO_MANY_DETAIL
    if detail is not None:
        raise ToolInputError(detail_text(detail))


def _payment_effect(order: ProductOrder, before: int, amount: int) -> str:
    owed = to_pay_agorot(order)
    after = before + amount
    if after > owed:
        extra = f"This is {_shekels(after - owed)} more than the order comes to: ask her if the amount is right. "
    else:
        extra = ""
    if order.paid_at is not None:
        return f"{extra}The order is already marked paid. {_RECORD}"
    if after >= owed:
        return f"{extra}The order will be marked paid. {_RECORD}"
    return f"{_shekels(owed - after)} will be left to pay. {_RECORD}"


def _already(order: ProductOrder) -> dict[str, Any]:
    """This very payment went through before (a lost answer, a second press)."""
    return {
        "preview": False,
        "applied": False,
        "already_applied": True,
        "action": "Record a payment she received",
        "order": _order_detail(order),
        "next_step": (
            "A payment of this sum was already recorded on this order, a "
            "moment ago. Nothing was recorded now: do not record it again."
        ),
    }


def tool_record_payment(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _only(arguments, {"amount_agorot", "method", "paid_on"})
    access = _access(ctx, "business:write")
    body = _validated(
        OrderPaymentIn,
        {
            "amount_agorot": _whole(arguments, "amount_agorot"),
            "method": arguments.get("method"),
            "paid_on": arguments.get("paid_on"),
        },
    )
    day = body.paid_on or israel_today()
    order = _owned_order(ctx.db, access, _order_id(arguments))
    # The token alone is not the payment: sent with another order or sum, a used
    # token must be refused, never answered «already recorded». The day as it
    # came, so a second press after midnight still matches.
    spent_key = ":".join(
        str(part)
        for part in (
            arguments.get("confirm_token"),
            order.id,
            body.amount_agorot,
            body.method,
            body.paid_on,
        )
    )
    if arguments.get("confirm") is True:
        if not _token_unspent(spent_key):
            return _already(order)
        if not _attempt_ok(("record_payment", _ATTEMPTS), order.producer_id):
            raise ToolInputError("Too many payments recorded this hour. Try later.")
    count, before = _paid_so_far(ctx.db, order.id)
    if not arguments.get("confirm"):
        _refuse_unrecordable(order, body, count)
    # In `effect`: the dashboard assistant puts its own next_step.
    effect = f"{_payment_effect(order, before, body.amount_agorot)} {_READ_BACK}"

    def apply(db: Session, order_id: Any, actor: Actor) -> ProductOrder:
        # A payment does not touch the order's updated_at, so the token alone
        # would let a repeated confirm record it twice. `_run` holds the
        # business and order locks here: nothing is added after this check.
        if _paid_so_far(db, order_id) != (count, before):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=_CHANGED)
        return add_payment(
            db, order_id, body.amount_agorot, body.method, day, actor.user_id
        )

    try:
        done = _run(
            ctx,
            arguments,
            "payment",
            {
                "amount_agorot": body.amount_agorot,
                "method": body.method,
                "paid_on": day.isoformat(),
                # Signed with the preview: another payment in between voids it.
                "payments_before": count,
                "paid_before_agorot": before,
            },
            "Record a payment she received",
            apply,
            effect=effect,
        )
    except ToolInputError:
        # Two presses at once: the other one wrote it while this one waited.
        if arguments.get("confirm") is True and _paid_so_far(ctx.db, order.id) == (
            count + 1,
            before + body.amount_agorot,
        ):
            return _already(order)
        raise
    if done["applied"]:
        _spend_token(spent_key)
    return {
        **done,
        "effect": effect,
        "amount": _shekels(body.amount_agorot),
        "to_pay": _shekels(to_pay_agorot(order)),
        "paid_before": _shekels(before),
    }


PAYMENT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "record_payment",
        "title": "Record a payment",
        "description": (
            "She received money for one order, all of it or a part (a deposit, "
            "the balance): write it on the order. When the payments cover the "
            "order it is marked paid. For «paid» with no amount use "
            "update_order_status. When names are hidden or two orders fit, "
            "ask her for the time or total; never guess the order. Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "order_id": _ORDER_ID,
                "amount_agorot": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_PAYMENT_AGOROT,
                    "description": "What she received, in agorot: 50 shekels is 5000.",
                },
                "method": {
                    "type": "string",
                    "enum": list(get_args(PaymentMethod)),
                    "description": "How it was paid. Ask her if she did not say.",
                },
                "paid_on": {
                    "type": "string",
                    "maxLength": 10,
                    "description": "The day it was paid, YYYY-MM-DD. Leave out for today.",
                },
                **_CONFIRM,
            },
            "required": ["order_id", "amount_agorot", "method"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "openWorldHint": False},
    },
]

PAYMENT_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "record_payment": tool_record_payment,
}
