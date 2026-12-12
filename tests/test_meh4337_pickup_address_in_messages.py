"""
Module:   test_meh4337_pickup_address_in_messages
Purpose:  A pickup order's «אושרה» and «מוכנה» messages name where to come:
          the WhatsApp in its «אופן קבלה» parameter («איסוף מהכתובת …»), the
          email in a «כתובת לאיסוף» line. As public as the business made it
          (city only when approximate); a delivery, or a business with no
          location, keeps the bare word. The day-before reminder is unchanged.
Related:  backend/app/services/product_order_outbox.py (pickup_place,
          _fulfilment_text, address_line_for),
          backend/app/services/product_order_customer_messages.py
History:  MEH-4337 (creation; Sapir 05/12 «למה אין כתובת?»)
"""

import pytest

from app.models.catalog import ProducerLocation
from app.services import product_order_outbox as outbox
from app.services import whatsapp_templates as wt
from app.services.product_order_customer_messages import customer_messages
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import (
    Wire,
    due_order,
    outcome_of,
    owe_now,
)


def _primary(db, shop, precision="exact"):
    db.query(ProducerLocation).filter_by(producer_id=shop.producer.id).delete()
    db.add(
        ProducerLocation(
            producer_id=shop.producer.id,
            kind="branch",
            is_primary=True,
            address="הרצל 12",
            city="רחובות",
            location_precision=precision,
        )
    )
    db.commit()


def _whatsapp(db, monkeypatch, kind, status, **over):
    fulfilment = over.get("fulfilment", "pickup")
    precision = over.get("precision", "exact")
    wire = Wire(monkeypatch)
    shop = Shop(db, home=False)
    if precision:
        _primary(db, shop, precision)
    order = due_order(db, shop, status, fulfilment=fulfilment)
    row = owe_now(db, order, kind, "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    return template


@pytest.mark.parametrize(
    ("kind", "status", "cls"),
    [
        ("ready", "ready", wt.ProductOrderReadyV1),
        ("confirmed", "confirmed", wt.ProductOrderConfirmedV1),
    ],
)
def test_the_whatsapp_names_the_pickup_address(db, monkeypatch, kind, status, cls):
    template = _whatsapp(db, monkeypatch, kind, status)
    assert isinstance(template, cls)
    assert template.fulfilment == "איסוף מהכתובת הרצל 12, רחובות"


def test_an_approximate_location_names_the_city_only(db, monkeypatch):
    template = _whatsapp(db, monkeypatch, "ready", "ready", precision="approximate")
    assert template.fulfilment == "איסוף מהכתובת רחובות"


def test_an_order_at_a_point_names_the_point_not_the_city_alone(db, monkeypatch):
    """MEH-4186 pilot: the buyer of an order at an approximate point read
    «חיפה» and could not tell where to collect. The point's name comes first;
    its street stays off (approximate)."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    _primary(db, shop)
    point = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label="צרכניית כרמל",
        address="חורב 5",
        city="חיפה",
        location_precision="approximate",
    )
    db.add(point)
    db.commit()
    order = due_order(db, shop, "ready", fulfilment="pickup", pickup_location_id=point.id)
    row = owe_now(db, order, "ready", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    assert template.fulfilment == "איסוף מהכתובת צרכניית כרמל, חיפה"


def test_no_location_keeps_the_bare_word(db, monkeypatch):
    template = _whatsapp(db, monkeypatch, "ready", "ready", precision=None)
    assert template.fulfilment == "איסוף"


def test_a_delivery_names_no_address(db, monkeypatch):
    template = _whatsapp(db, monkeypatch, "ready", "ready", fulfilment="delivery")
    assert template.fulfilment == "משלוח"


def test_the_day_before_reminder_names_the_address_too(db, monkeypatch):
    """MEH-4343: the v2 reminder, no cancel invitation, the address in {{2}}."""
    template = _whatsapp(db, monkeypatch, "day_before", "confirmed")
    assert isinstance(template, wt.ProductOrderTomorrowV2)
    assert template.fulfilment == "איסוף מהכתובת הרצל 12, רחובות"


@pytest.mark.parametrize(
    ("kind", "status"), [("ready_email", "ready"), ("confirmed", "confirmed")]
)
def test_the_email_has_an_address_line(db, monkeypatch, kind, status):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    _primary(db, shop)
    buyer = make_user(db, email=f"{kind}-4337@example.com")
    order = due_order(db, shop, status, user_id=buyer.id, fulfilment="pickup")
    row = owe_now(db, order, kind, "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, _, body, _),) = wire.mail
    assert "\nכתובת לאיסוף: הרצל 12, רחובות\n" in body


def test_the_business_preview_shows_her_address(db):
    shop = Shop(db)
    _primary(db, shop)
    rows = {m["kind"]: m["text"] for m in customer_messages(db, shop.producer)}
    assert "אופן קבלה: איסוף מהכתובת הרצל 12, רחובות" in rows["ready"]
    assert "אופן קבלה: איסוף מהכתובת הרצל 12, רחובות" in rows["confirmed"]
    assert "אופן קבלה: איסוף מהכתובת הרצל 12, רחובות" in rows["day_before"]  # MEH-4343 v2
    assert "לבטל" not in rows["day_before"]


def test_the_new_order_whatsapp_tells_the_business_which_place(db, monkeypatch):
    """MEH-4157: a business with several pickup places sees which one."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    _primary(db, shop)
    order = due_order(db, shop, "pending", fulfilment="pickup")
    order.place_label = "שוק האיכרים, נמל תל אביב"
    db.commit()
    row = owe_now(db, order, "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    assert isinstance(template, wt.ProductOrderNewV1)
    assert template.fulfilment == "איסוף מהכתובת שוק האיכרים, נמל תל אביב"


def test_the_new_order_at_her_own_address_keeps_the_bare_word(db, monkeypatch):
    """No point chosen: the business knows her own address."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    _primary(db, shop)
    order = due_order(db, shop, "pending", fulfilment="pickup")
    row = owe_now(db, order, "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    assert template.fulfilment == "איסוף"


def test_the_new_order_email_names_the_point_too(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    _primary(db, shop)
    order = due_order(db, shop, "pending", fulfilment="pickup")
    order.place_label = "שוק האיכרים, נמל תל אביב"
    db.commit()
    row = owe_now(db, order, "new_order", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, _, body, _),) = wire.mail
    assert "איסוף מהכתובת שוק האיכרים, נמל תל אביב" in body
