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
    """MEH-4343: the reminder carries the address in {{2}} (v4 since 16/12)."""
    template = _whatsapp(db, monkeypatch, "day_before", "confirmed")
    assert isinstance(template, wt.ProductOrderTomorrowV4)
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


# MEH-3593: the dashboard tells a business her «הוראות איסוף» reach the buyer
# «במייל אחרי ההזמנה»; until 27/12 only rescue bags sent them.
_NOTE = "נכנסים מהכניסה האחורית ואומרים את הקוד בקופה"


def _note_mail(db, monkeypatch, kind, status, **order_over):
    """order_over may also carry the location's `precision` and `note`."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    _primary(db, shop, order_over.pop("precision", "exact"))
    db.query(ProducerLocation).filter_by(producer_id=shop.producer.id).update(
        {"pickup_note": order_over.pop("note", _NOTE)}
    )
    db.commit()
    buyer = make_user(db, email=f"{kind}-3593@example.com")
    order = due_order(db, shop, status, user_id=buyer.id, **order_over)
    row = owe_now(db, order, kind, "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, _, body, _),) = wire.mail
    return body


@pytest.mark.parametrize(
    ("kind", "status"), [("ready_email", "ready"), ("confirmed", "confirmed")]
)
def test_the_email_carries_the_pickup_note_under_the_address(
    db, monkeypatch, kind, status
):
    body = _note_mail(db, monkeypatch, kind, status, fulfilment="pickup")
    assert f"\nכתובת לאיסוף: הרצל 12, רחובות\nהוראות איסוף: {_NOTE}\n" in body


@pytest.mark.parametrize(
    ("precision", "over"),
    [
        ("approximate", {"fulfilment": "pickup"}),  # «בנקודה משוערת הן לא מוצגות»
        ("exact", {"fulfilment": "delivery"}),
    ],
)
def test_no_pickup_note_for_an_approximate_place_or_a_delivery(
    db, monkeypatch, precision, over
):
    body = _note_mail(
        db, monkeypatch, "confirmed", "confirmed", precision=precision, **over
    )
    assert "הוראות איסוף" not in body


def test_an_order_at_a_point_carries_that_points_note(db, monkeypatch):
    """The point's own note, not the primary location's."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    _primary(db, shop)
    db.query(ProducerLocation).filter_by(producer_id=shop.producer.id).update(
        {"pickup_note": "לא זה"}
    )
    point = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label="צרכניית כרמל",
        address="חורב 5",
        city="חיפה",
        location_precision="exact",
        pickup_note=_NOTE,
    )
    db.add(point)
    db.commit()
    buyer = make_user(db, email="point-3593@example.com")
    order = due_order(
        db,
        shop,
        "ready",
        user_id=buyer.id,
        fulfilment="pickup",
        pickup_location_id=point.id,
    )
    row = owe_now(db, order, "ready_email", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, _, body, _),) = wire.mail
    assert f"\nהוראות איסוף: {_NOTE}\n" in body
    assert "לא זה" not in body


def test_the_received_email_has_no_pickup_note_yet(db, monkeypatch):
    """«נשלחה» names no place before the business confirmed, so no note."""
    body = _note_mail(db, monkeypatch, "received", "pending", fulfilment="pickup")
    assert "הוראות איסוף" not in body


def test_a_link_in_the_note_does_not_become_a_button(db, monkeypatch):
    """The email frame draws a link as a Mehamakor button (_no_links)."""
    body = _note_mail(
        db,
        monkeypatch,
        "confirmed",
        "confirmed",
        note="לתשלום מראש: https://pay.example.com/x הקוד בקופה",
        fulfilment="pickup",
    )
    assert "\nהוראות איסוף: לתשלום מראש: הקוד בקופה\n" in body
    assert "pay.example.com" not in body


def test_a_removed_point_sends_no_note(db, monkeypatch):
    """The saved text of a point removed since has no note of its own; the
    primary location's note belongs to another place."""
    body = _note_mail(
        db,
        monkeypatch,
        "ready_email",
        "ready",
        fulfilment="pickup",
        place_label="שוק האיכרים, נמל תל אביב",
    )
    assert "כתובת לאיסוף: שוק האיכרים, נמל תל אביב" in body
    assert "הוראות איסוף" not in body
