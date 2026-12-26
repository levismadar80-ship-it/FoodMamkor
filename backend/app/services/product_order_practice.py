"""
Module:   product_order_practice
Purpose:  «הזמנת ניסיון»: the owner sends an order to her own business, walks it
          to the end and sees both sides, before a customer does.
Touches:  DB through the REAL paths (create_order, the business moves, the two
          views) inside a transaction that is ALWAYS rolled back. Nothing is
          kept: no order, event, outbox row or billing row, so nothing is sent.
Does NOT: hold state between taps: the caller sends every step again.
          Does NOT copy an order rule. A practice that drifted from the real
          flow would teach the owner something false.
Related:  app/routers/product_order_practice.py, product_order_create.py
          (`practice`), product_order_actions.py
History:  MEH-4882 (creation)
"""

import hashlib
import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.constants import PICKUP_CODE_DIGITS
from app.models.product_orders import ProductOrder
from app.schemas.product_order_buy import OrderCreateIn
from app.schemas.product_order_practice import (
    PracticeOrderIn,
    PracticeOrderOut,
    PracticeStepIn,
)
from app.services.product_order_actions import (
    business_confirm,
    business_hand_over,
    business_simple_move,
)
from app.services.product_order_create import create_order
from app.services.product_order_state import Actor
from app.services.product_order_views import business_view, buyer_view


def _practice_code(key: uuid.UUID) -> str:
    """The real code is drawn at random on every run, so it would change with
    each tap; this one belongs to the practice order."""
    number = int(hashlib.sha256(key.bytes).hexdigest(), 16) % 10**PICKUP_CODE_DIGITS
    return f"{number:0{PICKUP_CODE_DIGITS}d}"


def _take_step(
    db: Session, order: ProductOrder, step: PracticeStepIn, actor: Actor, code: str
) -> None:
    if step.action == "confirm":
        hours = (step.handover_from, step.handover_to)
        business_confirm(db, order.id, actor, step.final_total_agorot, hours)
    elif step.action == "handed":
        # What she typed is compared with the code the practice screen showed.
        typed = str(order.pickup_code) if step.pickup_code == code else step.pickup_code
        business_hand_over(db, order.id, actor, typed)
    else:
        to_status = "declined" if step.action == "decline" else step.action
        business_simple_move(db, order.id, actor, to_status, step.note)


def _both_sides(db: Session, order: ProductOrder, key: uuid.UUID) -> PracticeOrderOut:
    same = {"id": uuid.uuid5(key, "practice")}
    business: dict[str, Any] = {
        **business_view(db, order, owner=True),
        **same,
        "can_mark_sold_out": False,
    }
    buyer: dict[str, Any] = {
        **buyer_view(db, order),
        **same,
        # Links that lead out of the practice: a review of her own business,
        # and a payment page.
        "review_url": None,
        "prepay_link": None,
    }
    if buyer.get("pickup_code") is not None:
        buyer["pickup_code"] = _practice_code(key)
    return PracticeOrderOut.model_validate({"business": business, "buyer": buyer})


def run_practice(db: Session, body: PracticeOrderIn, user_id: Any) -> PracticeOrderOut:
    """Create the order, take the steps, read both sides, undo everything.

    create_order commits. In a session joined to `db`'s own connection with
    `create_savepoint`, that commit only releases a savepoint, and the
    rollback below undoes it with the rest."""
    key = body.order.idempotency_key
    order_in: OrderCreateIn = body.order.model_copy(
        # A key of its own: the caller's key must never replay a stored order.
        update={"idempotency_key": uuid.uuid4(), "code": None, "repeat_weekly": False}
    )
    actor = Actor("business", user_id)
    sandbox = Session(
        bind=db.connection(), join_transaction_mode="create_savepoint", autoflush=False
    )
    try:
        order = create_order(sandbox, order_in, None, practice=True).order
        for step in body.steps:
            _take_step(sandbox, order, step, actor, _practice_code(key))
            sandbox.flush()
        return _both_sides(sandbox, order, key)
    finally:
        sandbox.close()
        db.rollback()
