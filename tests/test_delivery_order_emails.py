"""A delivery order's emails name the delivery fee, and the business's one says
where to bring it (real-screens check 23/12). Before, 56 ₪ of food read as
«לתשלום: 85» with nothing in between, and the business was told to deliver
without an address.

Each case sends the real email through the outbox and reads what went out.
"""

import re

import pytest

from app.models.product_orders import ProductOrderItem
from app.services import product_order_outbox as outbox
from app.services.email_layout import text_to_html
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, owe_now

STATUS = {
    "new_order": "pending",
    "received": "pending",
    "confirmed": "confirmed",
    "ready_email": "ready",
}
DELIVERY = {
    "fulfilment": "delivery",
    "delivery_fee_agorot": 2900,
    "delivery_city": "תל אביב-יפו",
    "delivery_address": "דיזנגוף 1, דירה 4",
}


def _send(db, monkeypatch, kind, **over):
    wire = Wire(monkeypatch)
    buyer = make_user(db, email="delivery@example.com")
    order = due_order(db, Shop(db), STATUS[kind], user_id=buyer.id, **over)
    db.add(
        ProductOrderItem(order_id=order.id, name="חלה", qty=2, unit_price_agorot=2800)
    )
    db.commit()
    db.refresh(order)
    owe_now(db, order, kind, "email")
    outbox.dispatch_due(db)
    ((_, subject, body, _),) = wire.mail
    return subject, body


@pytest.mark.parametrize("kind", list(STATUS))
def test_the_delivery_fee_follows_the_items(db, monkeypatch, kind):
    subject, body = _send(db, monkeypatch, kind, **DELIVERY)
    lines = body.split("\n")
    assert lines.count("דמי משלוח: 29 ₪") == 1
    fee = lines.index("דמי משלוח: 29 ₪")
    assert lines[fee - 1].startswith("2 × חלה · ")
    assert "29\u00a0₪" in text_to_html(subject, body)  # never split


@pytest.mark.parametrize("over", [{}, {**DELIVERY, "delivery_fee_agorot": 0}])
def test_no_fee_no_fee_line(db, monkeypatch, over):
    _, body = _send(db, monkeypatch, "confirmed", **over)
    assert "דמי משלוח" not in body


def test_the_business_reads_where_to_deliver_the_fee_and_a_phone_to_dial(
    db, monkeypatch
):
    _, body = _send(db, monkeypatch, "new_order", **DELIVERY)
    assert "\nכתובת למשלוח: דיזנגוף 1, דירה 4, תל אביב-יפו\n" in body
    assert "\nדמי משלוח: 29 ₪\nלתשלום: " in body
    assert re.search(r"\nטלפון: 05\d-\d{3}-\d{4}\n", body)


def test_a_city_in_the_street_line_is_not_said_twice(db, monkeypatch):
    over = {**DELIVERY, "delivery_address": "דיזנגוף 1, תל אביב-יפו"}
    _, body = _send(db, monkeypatch, "new_order", **over)
    assert "\nכתובת למשלוח: דיזנגוף 1, תל אביב-יפו\n" in body


def test_a_street_named_after_its_city_still_gets_the_city(db, monkeypatch):
    over = {**DELIVERY, "delivery_city": "חיפה", "delivery_address": "דרך חיפה 10"}
    _, body = _send(db, monkeypatch, "new_order", **over)
    assert "\nכתובת למשלוח: דרך חיפה 10, חיפה\n" in body


def test_a_link_typed_as_an_address_is_not_a_button(db, monkeypatch):
    over = {**DELIVERY, "delivery_address": "https://bad.example/x"}
    _, body = _send(db, monkeypatch, "new_order", **over)
    assert "https://bad.example" not in body


def test_a_pickup_order_has_no_delivery_lines(db, monkeypatch):
    _, body = _send(db, monkeypatch, "new_order")
    assert "למשלוח" not in body and "דמי משלוח" not in body
