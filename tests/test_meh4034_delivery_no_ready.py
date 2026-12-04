"""
Module:   test_meh4034_delivery_no_ready
Purpose:  A delivery order has no «מוכנה לאיסוף» step: the server refuses to
          move it to «ready» for anyone (409, Hebrew), sends nothing, and logs
          no event. A pickup still moves. Until 04/12 only the dashboard hid
          the button (OrderActions.jsx), so a direct call, a stale tab or an
          admin could set it, and the buyer got «ההזמנה מוכנה לאיסוף» for an
          order on its way to her.
Related:  backend/app/services/product_order_state.py (apply_transition)
History:  MEH-4034 (creation, 04/12/2026)
"""

import pytest
from fastapi import HTTPException

from app.models.product_orders import ProductOrderEvent
from app.services import product_order_actions as actions
from app.services.product_order_state import (
    READY_NOT_FOR_DELIVERY_DETAIL,
    Actor,
    InvalidTransition,
    apply_transition,
)
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order, owed


@pytest.mark.parametrize("actor", ["business", "admin"])
def test_a_delivery_cannot_be_marked_ready(db, actor):
    order = due_order(db, Shop(db), "confirmed", fulfilment="delivery")
    with pytest.raises(InvalidTransition) as refused:
        apply_transition(db, order, "ready", Actor(actor))
    assert refused.value.detail == READY_NOT_FOR_DELIVERY_DETAIL
    assert not refused.value.forbidden  # 409: the move does not exist here
    db.rollback()
    db.refresh(order)
    assert order.status == "confirmed"
    assert db.query(ProductOrderEvent).filter_by(order_id=order.id, to_status="ready").count() == 0
    assert [k for k in owed(db, order.id) if k[0].startswith("ready")] == []


def test_the_business_route_answers_409_in_hebrew(db):
    order = due_order(db, Shop(db), "confirmed", fulfilment="delivery")
    with pytest.raises(HTTPException) as refused:
        actions.business_simple_move(db, order.id, Actor("business"), "ready", None)
    assert refused.value.status_code == 409
    assert refused.value.detail == READY_NOT_FOR_DELIVERY_DETAIL


def test_a_pickup_still_moves_to_ready(db):
    order = due_order(db, Shop(db), "confirmed", fulfilment="pickup")
    apply_transition(db, order, "ready", Actor("business"))
    db.commit()
    assert order.status == "ready"


def test_a_delivery_can_still_be_handed_over(db):
    order = due_order(db, Shop(db), "confirmed", fulfilment="delivery")
    apply_transition(db, order, "handed", Actor("business"))
    db.commit()
    assert order.status == "handed"
