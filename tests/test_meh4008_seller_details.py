"""MEH-4008 — the seller's name and business number reach the buyer after the
order, not only before it (Consumer Protection Law §14ג: a written record).

* A buyer with an account gets a confirmation email that names the seller and
  her number. A guest has no email address, so she is owed none.
* The buyer's order page (the link in the WhatsApp confirmation) carries the
  number, so the WhatsApp channel reaches it too: the approved WhatsApp
  template's text cannot change without a new Meta approval.
"""

from app.models.product_orders import ProducerOrderSettings, ProductOrderNotification
from app.services import product_order_outbox as outbox
from app.services.product_order_state import Actor, apply_transition
from app.services.product_order_views import buyer_view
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
CONFIRMED_EMAIL = ("confirmed", "email")


def _confirm(db, shop, buyer):
    order = due_order(db, shop, "pending", user_id=buyer.id if buyer else None)
    apply_transition(db, order, "confirmed", BUSINESS)
    db.commit()
    return order


def test_confirming_an_account_buyers_order_owes_her_an_email(db):
    shop = Shop(db)
    order = _confirm(db, shop, make_user(db, email="buyer-4008@example.com"))
    assert CONFIRMED_EMAIL in owed(db, order.id)
    assert ("confirmed", "whatsapp") in owed(db, order.id)


def test_a_guest_buyer_is_owed_no_confirmation_email(db):
    shop = Shop(db)
    order = _confirm(db, shop, None)
    assert CONFIRMED_EMAIL not in owed(db, order.id)
    assert ("confirmed", "whatsapp") in owed(db, order.id)


def test_the_confirmation_email_names_the_seller_and_her_number(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="reader-4008@example.com")
    row = owe_now(
        db, due_order(db, shop, "confirmed", user_id=buyer.id), *CONFIRMED_EMAIL
    )
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    to, subject, body, _ = wire.mail[0]
    assert to == "reader-4008@example.com"
    assert shop.producer.name in subject
    assert f"המוכר: {shop.producer.name}" in body
    assert "מס׳ עוסק / ת״ז 512345678" in body
    assert "מהמקור לא המוכרת ולא צד לעסקה" in body
    assert "/he/order/" in body  # the order page, token in the fragment


def test_an_unverified_address_gets_no_confirmation_email(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="maybe-not-hers@example.com")
    buyer.email_verified = False
    db.commit()
    row = owe_now(
        db, due_order(db, shop, "confirmed", user_id=buyer.id), *CONFIRMED_EMAIL
    )
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.mail == []


def test_a_confirmation_email_for_an_order_closed_since_is_dropped(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="closed-4008@example.com")
    row = owe_now(
        db, due_order(db, shop, "cancelled", user_id=buyer.id), *CONFIRMED_EMAIL
    )
    outbox.dispatch_due(db)
    fresh = db.get(ProductOrderNotification, row.id)
    assert fresh.outcome != "sent"
    assert wire.mail == []


def test_the_buyers_order_page_carries_the_number(db):
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    assert buyer_view(db, order)["seller_id_number"] == "512345678"


def test_a_business_with_no_number_shows_none_on_the_order_page(db):
    shop = Shop(db)
    settings = (
        db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    )
    settings.business_id_number = None
    db.commit()
    order = due_order(db, shop, "confirmed")
    assert buyer_view(db, order)["seller_id_number"] is None
