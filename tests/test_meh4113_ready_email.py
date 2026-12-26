"""
Module:   test_meh4113_ready_email
Purpose:  When the business marks an order ready, every buyer gets the
          «מוכנה» WhatsApp (product_order_ready_v1) and a buyer with an account
          also one email (pickup or delivery wording), unless the order moved
          on or its window ended before it went out. A paid order's email does
          not ask for money.
Related:  backend/app/services/product_order_outbox.py (on_status, _ready_email)
History:  MEH-4113 (creation)
"""

from datetime import timedelta

import pytest

from app.models.product_orders import ProductOrderItem
from app.services import product_order_outbox as outbox
from app.services.product_order_customer_messages import customer_messages
from app.services.product_order_state import Actor, apply_transition
from app.services import whatsapp_templates as wt
from app.services.product_order_customer_messages import WHATSAPP_KINDS
from app.utils.clock import utc_now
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
    order = due_order(db, Shop(db), "confirmed", user_id=buyer.id if buyer else None)
    apply_transition(db, order, "ready", BUSINESS)
    db.commit()
    return order


def test_marking_ready_owes_an_account_buyer_the_whatsapp_and_no_email(db):
    """MEH-4345 (Sapir 06/12): WhatsApp only; the email is a fallback."""
    order = _ready(db, make_user(db, email="ready-4113@example.com"))
    assert [k for k in owed(db, order.id) if k[0].startswith("ready")] == [
        ("ready", "whatsapp")
    ]


def test_handing_over_without_ready_owes_no_ready_email(db):
    buyer = make_user(db, email="straight-4113@example.com")
    order = due_order(db, Shop(db), "confirmed", user_id=buyer.id)
    apply_transition(db, order, "handed", BUSINESS)
    db.commit()
    assert [k for k in owed(db, order.id) if k[0] == "ready_email"] == []
    assert ("review_request", "email") in owed(db, order.id)  # the move did owe


def test_marking_ready_owes_a_guest_the_whatsapp_and_no_email(db):
    order = _ready(db, None)
    assert [k for k in owed(db, order.id) if k[0].startswith("ready")] == [
        ("ready", "whatsapp")
    ]


def test_the_ready_whatsapp_goes_to_her_phone_filled_in(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db, home=False)
    order = due_order(db, shop, "ready", fulfilment="pickup")
    row = owe_now(db, order, "ready", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((to, template, _),) = wire.wa
    assert to == f"+{order.customer_phone}"
    assert isinstance(template, wt.ProductOrderReadyV1)
    assert template.business_name == shop.producer.name
    assert template.fulfilment == "איסוף"
    assert template.day.startswith("יום ")
    assert "/he/order/" in template.link
    assert wire.mail == []


@pytest.mark.parametrize(
    ("kind", "channel"), [("ready", "whatsapp"), ("ready_email", "email")]
)
def test_nothing_says_ready_once_the_window_has_ended(db, monkeypatch, kind, channel):
    """A business that marks it ready after the slot, or a message held past it
    (downtime, Shabbat): «מחכים לכם ב...» would name a time already gone."""
    wire = Wire(monkeypatch)
    buyer = make_user(db, email=f"late-{kind}-4113@example.com")
    past = utc_now() - timedelta(hours=3)
    order = due_order(
        db,
        Shop(db),
        "ready",
        user_id=buyer.id,
        slot_start=past,
        slot_end=past + timedelta(hours=1),
    )
    row = owe_now(db, order, kind, channel)
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "not_relevant", 0)
    assert wire.wa == [] and wire.mail == []


def _send(db, monkeypatch, fulfilment, **over):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(
        db, email=f"{fulfilment}{'-paid' if over else ''}-4113@example.com"
    )
    order = due_order(
        db, shop, "ready", user_id=buyer.id, fulfilment=fulfilment, **over
    )
    db.add(
        ProductOrderItem(order_id=order.id, name="חלה", qty=2, unit_price_agorot=2800)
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
    assert body.startswith(f"ההזמנה שלכם מ{name} מוכנה לאיסוף. מחכים לכם.\nתאריך: יום ")
    assert "\nלתשלום: 56 ₪\n" in body
    assert "\nמה הזמנתם:\n2 × חלה · " in body  # + the line price (13/12)
    assert "\nלפרטי ההזמנה: http" in body and "/he/order/" in body


def test_a_paid_order_is_not_asked_to_pay(db, monkeypatch):
    """MEH-3962 lets the business mark «שולם» from «אושרה» on."""
    _, (_, _, body, _) = _send(db, monkeypatch, "pickup", paid_at=utc_now())
    assert "לתשלום" not in body
    assert "\nתאריך: יום " in body and "\nמה הזמנתם:" in body


def test_the_delivery_email_says_the_delivery_is_coming(db, monkeypatch):
    name, (_, _, body, _) = _send(db, monkeypatch, "delivery")
    assert body.startswith(
        f"ההזמנה שלכם מ{name} מוכנה, ותגיע אליכם במשלוח.\nתאריך: יום "
    )
    assert "\nאופן קבלה: משלוח" in body
    assert "\nמה הזמנתם:\n2 × חלה · " in body  # + the line price (13/12)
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


def test_the_business_sees_the_ready_whatsapp_after_the_day_before_reminder(db):
    msgs = customer_messages(db, Shop(db).producer)
    kinds = [m["kind"] for m in msgs]
    assert "ready" in WHATSAPP_KINDS
    assert kinds.index("ready") == kinds.index("day_of") + 1
    assert "ready_email" not in kinds  # MEH-4345: a fallback, not a message she gets
    by_kind = {m["kind"]: m["text"] for m in msgs}
    assert by_kind["ready"].startswith("שלום, ההזמנה שלכם מבית העסק ")
    assert "אופן קבלה: איסוף" in by_kind["ready"]
    assert "{{" not in by_kind["ready"]
