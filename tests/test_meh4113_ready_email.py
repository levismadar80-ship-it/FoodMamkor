"""
Module:   test_meh4113_ready_email
Purpose:  When the business marks an order ready, a buyer with an account gets
          one email saying so (pickup or delivery wording), unless the order
          moved on before it went out. A guest is owed nothing new.
Related:  backend/app/services/product_order_outbox.py (on_status, _ready_email)
History:  MEH-4113 (creation)
"""

import pytest

from app.models.product_orders import ProductOrderItem
from app.services import product_order_outbox as outbox
from app.services.product_order_customer_messages import customer_messages
from app.services.product_order_state import Actor, apply_transition
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import (
    Wire,
    due_order,
    outcome_of,
    owe_now,
    owed,
)

BUSINESS = Actor("business")


def _ready(db, buyer):
    order = due_order(
        db, Shop(db), "confirmed", user_id=buyer.id if buyer else None
    )
    apply_transition(db, order, "ready", BUSINESS)
    db.commit()
    return order


def test_marking_ready_owes_an_account_buyer_one_email(db):
    order = _ready(db, make_user(db, email="ready-4113@example.com"))
    assert [k for k in owed(db, order.id) if k[0] == "ready_email"] == [
        ("ready_email", "email")
    ]


def test_handing_over_without_ready_owes_no_ready_email(db):
    buyer = make_user(db, email="straight-4113@example.com")
    order = due_order(db, Shop(db), "confirmed", user_id=buyer.id)
    apply_transition(db, order, "handed", BUSINESS)
    db.commit()
    assert [k for k in owed(db, order.id) if k[0] == "ready_email"] == []
    assert ("review_request", "email") in owed(db, order.id)  # the move did owe


def test_marking_ready_owes_a_guest_nothing(db):
    order = _ready(db, None)
    assert [k for k in owed(db, order.id) if k[0] == "ready_email"] == []


def _send(db, monkeypatch, fulfilment):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email=f"{fulfilment}-4113@example.com")
    order = due_order(db, shop, "ready", user_id=buyer.id, fulfilment=fulfilment)
    db.add(
        ProductOrderItem(
            order_id=order.id, name="חלה", qty=2, unit_price_agorot=2800
        )
    )
    db.commit()
    db.refresh(order)
    row = owe_now(db, order, "ready_email", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    (mail,) = wire.mail
    return shop.producer.name, mail


def test_the_pickup_email_says_ready_for_pickup_and_links_the_order(db, monkeypatch):
    name, (to, subject, body, _) = _send(db, monkeypatch, "pickup")
    assert to == "pickup-4113@example.com"
    assert subject == f"ההזמנה מ{name} מוכנה"
    assert body.startswith(f"ההזמנה שלכם מ{name} מוכנה לאיסוף. מחכים לכם ביום ")
    assert "לתשלום 56 ₪." in body
    assert "\nמה הזמנתם:\n2 × חלה\n" in body
    assert "\nפרטי ההזמנה: http" in body and "/he/order/" in body


def test_the_delivery_email_says_the_delivery_is_coming(db, monkeypatch):
    name, (_, _, body, _) = _send(db, monkeypatch, "delivery")
    assert body.startswith(f"ההזמנה שלכם מ{name} מוכנה והמשלוח יגיע ביום ")
    assert "\nמה הזמנתם:\n2 × חלה\n" in body
    assert "לאיסוף" not in body


@pytest.mark.parametrize("status", ["handed", "cancelled", "no_show"])
def test_an_order_that_moved_on_before_the_email_went_out_gets_none(
    db, monkeypatch, status
):
    wire = Wire(monkeypatch)
    buyer = make_user(db, email=f"{status}-4113@example.com")
    order = due_order(db, Shop(db), status, user_id=buyer.id)
    row = owe_now(db, order, "ready_email", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "not_relevant", 0)
    assert wire.mail == []


def test_an_unverified_address_gets_no_ready_email(db, monkeypatch):
    wire = Wire(monkeypatch)
    buyer = make_user(db, email="unverified-4113@example.com")
    buyer.email_verified = False
    db.commit()
    order = due_order(db, Shop(db), "ready", user_id=buyer.id)
    row = owe_now(db, order, "ready_email", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.mail == []


def test_the_business_sees_the_ready_email_after_the_day_before_reminder(db):
    msgs = customer_messages(Shop(db).producer)
    kinds = [m["kind"] for m in msgs]
    assert kinds.index("ready_email") == kinds.index("day_before") + 1
    (ready,) = [m for m in msgs if m["kind"] == "ready_email"]
    assert "מוכנה לאיסוף" in ready["text"]  # the sample order is a pickup
