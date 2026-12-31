"""
Module:   test_pickup_cant_come
Purpose:  The v4 day-before WhatsApp of a pickup order has a second button,
          «לא מסתדר לי»: a tap marks the order for the business, answers the
          buyer and emails the business at once; the latest tap wins. A
          reminder with buttons stamps arrival_asked_at, so the business can
          see who has not answered. Meta refusing v4 falls back to v3, then v2.
Related:  backend/app/services/product_order_arrival.py ·
          backend/app/services/product_order_outbox.py (_tomorrow, _stamp_asked,
          owe_buyer_cant_come) · tests/test_pickup_arrival_confirm.py
History:  Sapir 16/12/2026 («רשימה + כפתור לא מסתדר לי», texts «מאשרת»
          00:57); Refs MEH-4467.
"""

from __future__ import annotations

import pytest
from app.services import product_order_arrival as arrival
from app.services import product_order_outbox as outbox
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from app.services.whatsapp_template_bodies import META_BODIES, META_BUTTONS
from app.services.whatsapp_template_lint import lint
from app.utils.clock import utc_now

from tests.test_meh3263_order_route import Shop, flag_on, stored_order  # noqa: F401
from tests.test_meh3296_order_notifications import (
    Wire,
    due_order,
    outcome_of,
    owe_now,
    owed,
)
from tests.test_pickup_arrival_confirm import (
    OTHER_PHONE,
    _post,
    _tap,
    _texts,
    webhook_settings,  # noqa: F401
)

# --- the template ------------------------------------------------------------


def test_the_v4_body_and_buttons_pass_metas_rules():
    body = META_BODIES["product_order_tomorrow_v4"]
    assert lint(body) == []
    # body fields only: both payloads ride on the buttons
    assert body.count("{{") == len(wt.ProductOrderTomorrowV4.model_fields) - 2
    assert "לבטל" not in body  # MEH-4343: «לא מסתדר לי» cancels nothing
    assert META_BUTTONS["product_order_tomorrow_v4"] == (
        "אני מגיע/ה לאסוף",
        "לא מסתדר לי",
    )
    for button in META_BUTTONS["product_order_tomorrow_v4"]:
        assert len(button) <= 25  # Meta's cap
        assert f"\"{button}\"" in body  # the text names each button


def test_each_button_carries_its_own_payload(db):
    order = stored_order(db, Shop(db), "confirmed")
    template = wt.ProductOrderTomorrowV4(
        business_name="מאפיית הדר",
        fulfilment="איסוף",
        starts="10:00",
        ends="12:00",
        link="https://example.com/o",
        payload=arrival.payload_for(order),
        cant_payload=arrival.cant_payload_for(order),
    )
    body, confirm, cant = template.to_components()
    assert len(body["parameters"]) == 5
    assert (confirm["index"], cant["index"]) == (0, 1)
    assert confirm["parameters"] == [
        {"type": "payload", "payload": f"arrive:{order.id}"}
    ]
    assert cant["parameters"] == [{"type": "payload", "payload": f"cant:{order.id}"}]


# --- which reminder goes out --------------------------------------------------


def test_both_buttons_are_live_by_sapirs_word():
    # Sapir 15/12 «תניח שמטא אישרה», the same for v4 (16/12).
    assert outbox.PICKUP_CONFIRM_LIVE is True
    assert outbox.PICKUP_CANT_LIVE is True


def test_a_pickup_gets_v4_and_is_marked_asked(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    assert isinstance(template, wt.ProductOrderTomorrowV4)
    assert template.cant_payload == f"cant:{order.id}"
    db.refresh(order)
    assert order.arrival_asked_at is not None


def test_a_delivery_gets_v2_and_is_not_marked_asked(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = due_order(
        db,
        Shop(db),
        "confirmed",
        fulfilment="delivery",
        delivery_address="הרצל 1",
        delivery_city="חיפה",
    )
    owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    ((_, template, _),) = wire.wa
    assert isinstance(template, wt.ProductOrderTomorrowV2)
    db.refresh(order)
    assert order.arrival_asked_at is None


def test_turning_the_confirm_button_off_stops_both(db, monkeypatch):
    monkeypatch.setattr(outbox, "PICKUP_CONFIRM_LIVE", False)
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed")
    owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    ((_, template, _),) = wire.wa
    assert isinstance(template, wt.ProductOrderTomorrowV2)


def _meta_refuses(monkeypatch, refused, status=404):
    sent = []

    def fake_wa(to, template, test_cause=False):
        sent.append(type(template))
        if isinstance(template, refused):
            return whatsapp.WhatsAppSendResult(
                outcome="failed", ok=False, http_status=status
            )
        return whatsapp.WhatsAppSendResult(outcome="accepted", ok=True, http_status=200)

    monkeypatch.setattr(outbox.whatsapp, "send_template_result", fake_wa)
    return sent


def test_v4_not_approved_falls_back_to_v3_and_still_counts_as_asked(db, monkeypatch):
    sent = _meta_refuses(monkeypatch, (wt.ProductOrderTomorrowV4,))
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert sent == [wt.ProductOrderTomorrowV4, wt.ProductOrderTomorrowV3]
    assert outcome_of(db, row) == ("sent", None, 0)
    db.refresh(order)
    assert order.arrival_asked_at is not None  # v3 has a button too


def test_v4_and_v3_not_approved_fall_back_to_v2_not_asked(db, monkeypatch):
    sent = _meta_refuses(
        monkeypatch, (wt.ProductOrderTomorrowV4, wt.ProductOrderTomorrowV3)
    )
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert sent == [
        wt.ProductOrderTomorrowV4,
        wt.ProductOrderTomorrowV3,
        wt.ProductOrderTomorrowV2,
    ]
    assert outcome_of(db, row) == ("sent", None, 0)
    db.refresh(order)
    assert order.arrival_asked_at is None  # v2 has no button to answer


def test_a_meta_outage_on_v4_is_retried_not_downgraded(db, monkeypatch):
    sent = _meta_refuses(monkeypatch, (wt.ProductOrderTomorrowV4,), status=503)
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert sent == [wt.ProductOrderTomorrowV4]
    assert outcome_of(db, row) == ("pending", "provider", 1)


# --- the tap ------------------------------------------------------------------


def test_cant_marks_the_order_answers_her_and_owes_the_business_an_email(
    db, monkeypatch
):
    sent = _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    assert arrival.confirm_from_tap(db, _tap(arrival.cant_payload_for(order))) == "cant"
    db.refresh(order)
    assert order.arrival_cant_at is not None
    assert str(order.status) == "confirmed"  # not a cancel
    assert ("buyer_cant_come", "email") in owed(db, order.id)
    ((_, body, _),) = sent
    assert body == (
        "קיבלנו. ההזמנה עדיין שמורה, ובית העסק "
        f"{order.producer.name} יחזור אליכם כדי לתאם מועד אחר."
    )


def test_a_second_cant_answers_again_and_emails_once(db, monkeypatch):
    sent = _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    cant = arrival.cant_payload_for(order)
    arrival.confirm_from_tap(db, _tap(cant))
    db.refresh(order)
    first = order.arrival_cant_at
    assert (
        arrival.confirm_from_tap(db, _tap(cant, message_id="wamid.tap02"))
        == "already_cant"
    )
    db.refresh(order)
    assert order.arrival_cant_at == first
    assert owed(db, order.id).count(("buyer_cant_come", "email")) == 1
    assert len(sent) == 2


def test_the_latest_tap_wins(db, monkeypatch):
    _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    arrival.confirm_from_tap(db, _tap(order))
    assert arrival.confirm_from_tap(db, _tap(arrival.cant_payload_for(order))) == "cant"
    db.refresh(order)
    assert (order.arrival_confirmed_at, order.arrival_cant_at is not None) == (
        None,
        True,
    )
    assert arrival.confirm_from_tap(db, _tap(order)) == "confirmed"
    db.refresh(order)
    assert order.arrival_cant_at is None and order.arrival_confirmed_at is not None


def test_the_business_hears_the_last_tap_only(db, monkeypatch):
    """MEH-4467: taken back before the email left, it is not sent; tapped again
    after that, it is owed again."""
    _texts(monkeypatch)
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed")
    cant = arrival.cant_payload_for(order)
    arrival.confirm_from_tap(db, _tap(cant))
    arrival.confirm_from_tap(db, _tap(order, message_id="wamid.back"))
    outbox.dispatch_due(db)
    assert wire.mail == []
    arrival.confirm_from_tap(db, _tap(cant, message_id="wamid.again"))
    outbox.dispatch_due(db)
    assert len(wire.mail) == 1


@pytest.mark.parametrize("status", ["cancelled", "handed"])
def test_cant_on_a_closed_order_marks_nothing_and_emails_no_one(
    db, monkeypatch, status
):
    sent = _texts(monkeypatch)
    order = stored_order(db, Shop(db), status, idempotency_key=f"k-cant-{status}")
    payload = arrival.cant_payload_for(order)
    assert arrival.confirm_from_tap(db, _tap(payload)) == "not_open"
    db.refresh(order)
    assert order.arrival_cant_at is None
    assert ("buyer_cant_come", "email") not in owed(db, order.id)
    assert "כבר לא פעילה" in sent[0][1]


def test_cant_from_another_phone_marks_nothing(db, monkeypatch):
    sent = _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    payload = arrival.cant_payload_for(order)
    assert arrival.confirm_from_tap(db, _tap(payload, phone=OTHER_PHONE)) == (
        "wrong_phone"
    )
    db.refresh(order)
    assert order.arrival_cant_at is None
    assert owed(db, order.id) == []
    assert sent == []


def test_a_broken_cant_payload_is_ignored(db, monkeypatch):
    sent = _texts(monkeypatch)
    assert arrival.confirm_from_tap(db, _tap("cant:not-a-uuid")) == "not_ours"
    assert sent == []


# --- the email and the list ----------------------------------------------------


def test_the_business_email_asks_to_call_back(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, "confirmed", arrival_cant_at=utc_now())
    owe_now(db, order, "buyer_cant_come", "email")
    outbox.dispatch_due(db)
    ((to, subject, body, _),) = wire.mail
    assert to == shop.owner.email
    assert subject == f"{shop.producer.name}: בקשה לתאם מועד איסוף אחר"
    assert body.startswith("התקבלה בקשה מדנה לוי: לא מסתדר להגיע לאיסוף ביום ")
    assert "צרו קשר כדי לקבוע מועד אחר.\nלפרטי ההזמנה: " in body
    assert wire.wa == []  # email only


def test_a_signed_cant_tap_through_the_webhook(
    client,
    db,
    webhook_settings,  # noqa: F811
    monkeypatch,
):
    _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    payload = arrival.cant_payload_for(order)
    response = _post(client, _tap(payload, message_id="wamid.hookcant"))
    assert response.status_code == 200
    db.expire_all()
    db.refresh(order)
    assert order.arrival_cant_at is not None


def test_the_business_list_carries_both_stamps(
    client,
    db,
    monkeypatch,
    flag_on,  # noqa: F811
):
    _texts(monkeypatch)
    Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    url = "/producers/me/product-orders"
    (before,) = client.get(url, headers=shop.headers).json()["orders"]
    assert (before["arrival_asked_at"], before["arrival_cant_at"]) == (None, None)
    owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    arrival.confirm_from_tap(db, _tap(arrival.cant_payload_for(order)))
    (after,) = client.get(url, headers=shop.headers).json()["orders"]
    assert after["arrival_asked_at"] is not None
    assert after["arrival_cant_at"] is not None


def test_accepting_a_new_time_clears_the_old_answer(db):
    """Review fix: «לא מסתדר לי» on the old time must not stay on the card
    once the buyer accepts the new time the business offered."""
    from datetime import timedelta

    from app.services.product_order_actions import buyer_accept_change
    from app.services.product_order_state import Actor
    from app.utils.clock import utc_now

    now = utc_now()
    new_start = now + timedelta(days=3)
    order = stored_order(
        db,
        Shop(db),
        "change_proposed",
        slot_start=now + timedelta(hours=5),
        slot_end=now + timedelta(hours=6),
        proposed_slot_start=new_start,
        proposed_slot_end=new_start + timedelta(hours=1),
    )
    order.arrival_asked_at = now
    order.arrival_cant_at = now
    db.commit()
    buyer_accept_change(db, order, Actor("customer"))
    db.commit()
    db.refresh(order)
    assert order.status == "confirmed"
    assert order.arrival_cant_at is None
    assert order.arrival_asked_at is None
    assert order.arrival_confirmed_at is None
