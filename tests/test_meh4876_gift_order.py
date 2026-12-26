"""MEH-4876 — an order sent as a gift.

The buyer stays the buyer (name, verified phone, messages, payment). The
business and the driver get the recipient; the buyer's token page gets the
recipient's name only; a pickup or a weekly repeat cannot be a gift; and the
recipient is erased with the buyer.
"""

from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from app.models.models import DeliveryArea
from app.models.product_orders import ProductOrder
from app.schemas.product_order_gift import (
    GIFT_NEEDS_DELIVERY_DETAIL,
    GIFT_NO_REPEAT_DETAIL,
    GIFT_PHONE_DETAIL,
    GiftIn,
)
from app.services import product_order_outbox as outbox
from app.services.product_order_privacy import erase_buyer_details
from app.services.product_order_views import buyer_view, business_view
from tests import test_meh3263_order_route as route
from tests import test_meh4232_handover_link as handover
from tests._test_meh3263_order_route__common import (
    PHONE_STORED,
    Shop,
    send,
    stored_order,
)

flag_on = route.flag_on
sent = route.sent

GIFT = {
    "recipient_name": "נועה כהן",
    "recipient_phone": "052-987-6543",
    "message": "מזל טוב, באהבה מדנה",
}
STORED = {
    "gift_recipient_name": "נועה כהן",
    "gift_recipient_phone": "972529876543",
    "gift_message": "מזל טוב, באהבה מדנה",
}
GOING = {
    "fulfilment": "delivery",
    "delivery_city": "חיפה",
    "delivery_address": "הרצל 1, דירה 4",
}


def _delivering(db) -> Shop:
    shop = Shop(db)
    shop.producer.offers_delivery = True
    shop.producer.delivery_fee = 30
    db.add(DeliveryArea(producer_id=shop.producer.id, city="חיפה"))
    db.commit()
    return shop


def _gift_order(db, shop, status="pending", **over) -> ProductOrder:
    return stored_order(db, shop, status, **{**GOING, **STORED, **over})


def test_a_gift_keeps_the_buyer_and_stores_the_recipient(client, db, flag_on, sent):
    shop = _delivering(db)
    res = send(client, shop, sent, gift=GIFT, **GOING)
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["gift_recipient_name"] == "נועה כהן"
    assert body["customer_name"] == "דנה לוי"
    # The page opens with a token alone: no recipient phone, no greeting.
    assert "gift" not in body
    for private in ("9876543", "987-6543", "באהבה"):
        assert private not in res.text, private
    order = db.query(ProductOrder).one()
    assert order.customer_phone == PHONE_STORED
    assert {k: getattr(order, k) for k in STORED} == STORED


@pytest.mark.parametrize(
    ("over", "detail"),
    [
        ({"fulfilment": "pickup"}, GIFT_NEEDS_DELIVERY_DETAIL),
        ({**GOING, "repeat_weekly": True}, GIFT_NO_REPEAT_DETAIL),
    ],
)
def test_a_pickup_or_a_weekly_order_is_not_a_gift(
    client, db, flag_on, sent, over, detail
):
    res = send(client, _delivering(db), sent, gift=GIFT, **over)
    assert res.status_code == 422, res.text
    assert detail in res.text
    assert db.query(ProductOrder).count() == 0


@pytest.mark.parametrize(
    ("raw", "stored"),
    [("0529876543", "972529876543"), ("+972 4-812-3456", "97248123456")],
)
def test_the_recipient_may_have_a_mobile_or_a_landline(raw, stored):
    assert GiftIn(recipient_name="נועה", recipient_phone=raw).recipient_phone == stored


@pytest.mark.parametrize("raw", ["", "123", "+1 212 555 0100", "לא יודעת"])
def test_a_phone_that_cannot_be_dialled_is_refused(raw):
    with pytest.raises(ValidationError, match=GIFT_PHONE_DETAIL):
        GiftIn(recipient_name="נועה", recipient_phone=raw)


def test_a_name_without_letters_is_refused_and_a_blank_greeting_is_none():
    with pytest.raises(ValidationError):
        GiftIn(recipient_name=" - ", recipient_phone="0529876543")
    kept = GiftIn(
        recipient_name=" נועה  כהן ", recipient_phone="0529876543", message=" "
    )
    assert (kept.recipient_name, kept.message) == ("נועה כהן", None)


def test_only_the_business_reads_the_phone_and_the_greeting(db):
    shop = _delivering(db)
    order = _gift_order(db, shop)
    assert business_view(db, order)["gift"] == {
        "recipient_name": "נועה כהן",
        "recipient_phone": "972529876543",
        "message": "מזל טוב, באהבה מדנה",
    }
    buyer = buyer_view(db, order)
    assert buyer["gift_recipient_name"] == "נועה כהן"
    assert "972529876543" not in str(buyer)
    ordinary = stored_order(db, shop, **GOING)
    assert business_view(db, ordinary)["gift"] is None


def test_the_business_email_says_whom_to_deliver_to_and_who_pays(db):
    shop = _delivering(db)
    soon = datetime.now(UTC) + timedelta(hours=5)
    order = _gift_order(db, shop, expires_at=soon)
    _t, _s, body = outbox._business_text("new_order", order, datetime.now(UTC))
    assert "מתנה · למסירה: נועה כהן, 052-987-6543\n" in body
    assert "ברכה: מזל טוב, באהבה מדנה\n" in body
    assert "הזמנה ותשלום: דנה לוי, 050-123-4567\n" in body
    assert "לא לגבות במסירה\n" in body
    assert "לקוח:" not in body

    plain = stored_order(db, shop, expires_at=soon, **GOING)
    _t, _s, body = outbox._business_text("new_order", plain, datetime.now(UTC))
    assert "לקוח: דנה לוי\nטלפון: 050-123-4567\nמועד:" in body
    assert "מתנה" not in body and "לא לגבות" not in body


def test_a_link_in_the_greeting_never_becomes_a_button(db):
    shop = _delivering(db)
    order = _gift_order(
        db,
        shop,
        expires_at=datetime.now(UTC) + timedelta(hours=5),
        gift_recipient_name="נועה https://evil.example/a",
        gift_message="כנסו https://evil.example/b",
    )
    _t, _s, body = outbox._business_text("new_order", order, datetime.now(UTC))
    assert "evil.example/" not in body
    assert "https://evil.example" not in outbox.order_facts(order)


def test_the_buyers_email_names_the_recipient_only(db):
    order = _gift_order(db, _delivering(db))
    facts = outbox.order_facts(order)
    assert "מתנה עבור: נועה כהן\n" in facts
    assert "987-6543" not in facts and "באהבה" not in facts


def test_the_driver_gets_the_recipient_and_nothing_to_collect(client, db, flag_on):
    shop = Shop(db)
    handover._delivery(db, shop, **STORED)
    raw = handover._make(client, shop, place="גליל עליון", kind="delivery")
    res = handover._open(client, raw)
    (order,) = res.json()["orders"]
    assert order["is_gift"] is True
    assert order["customer_name"] == "נועה כהן"
    assert order["customer_phone"] == "972529876543"
    assert order["collect_agorot"] is None
    for private in ("דנה", PHONE_STORED, "באהבה"):
        assert private not in res.text, private


def test_erasing_the_buyer_erases_the_recipient(db):
    order = _gift_order(db, _delivering(db), "handed")
    erase_buyer_details(order)
    db.commit()
    db.refresh(order)
    assert [getattr(order, k) for k in STORED] == [None, None, None]


def test_a_recipient_without_a_phone_cannot_be_stored(db):
    with pytest.raises(IntegrityError):
        _gift_order(db, _delivering(db), gift_recipient_phone=None)
    db.rollback()
