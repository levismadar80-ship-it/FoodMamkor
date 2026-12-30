"""
Module:   test_pickup_arrival_confirm
Purpose:  The buyer taps «אני מגיע/ה לאסוף» on the day-before WhatsApp of a
          pickup order; the order is marked once, only from her own phone,
          only while it is open, and the business reads it on its order list.
Related:  backend/app/services/product_order_arrival.py ·
          backend/app/services/product_order_outbox.py (_buyer_template) ·
          backend/app/routers/whatsapp_webhook.py (_maybe_confirm_arrival)
History:  Sapir 15/12/2026 (Ontopo-style arrival confirmation); Refs MEH-4467.
"""

from __future__ import annotations

import json

import pytest
from app.models import InboundMessage
from app.services import product_order_arrival as arrival
from app.services import product_order_outbox as outbox
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from app.services.whatsapp_template_bodies import META_BODIES, META_BUTTONS
from app.services.whatsapp_template_lint import lint

from tests import test_meh_509_pr2c_webhook as hook
from tests.test_meh3263_order_route import (
    PHONE_STORED,
    Shop,
    flag_on,  # noqa: F401
    stored_order,
)
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now

OTHER_PHONE = "972509999999"


def _tap(order_or_payload, *, phone=PHONE_STORED, message_id="wamid.tap01"):
    payload = (
        order_or_payload
        if isinstance(order_or_payload, str)
        else arrival.payload_for(order_or_payload)
    )
    return {
        "from": phone,
        "id": message_id,
        "timestamp": "1716381000",
        "type": "button",
        "context": {"from": "972552553744", "id": "wamid.reminder01"},
        "button": {"payload": payload, "text": "אני מגיע/ה לאסוף"},
    }


def _texts(monkeypatch):
    sent = []
    monkeypatch.setattr(
        whatsapp,
        "send_text",
        lambda to, body, test_cause=False: sent.append((to, body, test_cause)) or True,
    )
    return sent


# --- the template ------------------------------------------------------------


def test_the_v3_body_and_button_pass_metas_rules():
    body = META_BODIES["product_order_tomorrow_v3"]
    assert lint(body) == []
    # body fields only: `payload` rides on the button, not in the body
    assert body.count("{{") == len(wt.ProductOrderTomorrowV3.model_fields) - 1
    assert "לבטל" not in body  # MEH-4343 holds in v3 too
    for button in META_BUTTONS["product_order_tomorrow_v3"]:
        assert len(button) <= 25  # Meta's cap


def test_the_payload_goes_to_the_button_not_the_body(db):
    order = stored_order(db, Shop(db), "confirmed")
    template = wt.ProductOrderTomorrowV3(
        business_name="מאפיית הדר",
        fulfilment="איסוף",
        starts="10:00",
        ends="12:00",
        link="https://example.com/o",
        payload=arrival.payload_for(order),
    )
    body, button = template.to_components()
    assert [p["text"] for p in body["parameters"]] == [
        "מאפיית הדר",
        "איסוף",
        "10:00",
        "12:00",
        "https://example.com/o",
    ]
    assert button["sub_type"] == "quick_reply" and button["index"] == 0
    assert button["parameters"] == [
        {"type": "payload", "payload": f"arrive:{order.id}"}
    ]


# --- which reminder goes out --------------------------------------------------


def test_before_meta_approves_every_order_keeps_v2(db, monkeypatch):
    monkeypatch.setattr(outbox, "PICKUP_CONFIRM_LIVE", False)
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed")
    owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    ((_, template, _),) = wire.wa
    assert isinstance(template, wt.ProductOrderTomorrowV2)


def test_once_live_a_pickup_gets_the_button(db, monkeypatch):
    # v3 alone, as before «לא מסתדר לי» (v4: tests/test_pickup_cant_come.py)
    monkeypatch.setattr(outbox, "PICKUP_CONFIRM_LIVE", True)
    monkeypatch.setattr(outbox, "PICKUP_CANT_LIVE", False)
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    ((_, template, _),) = wire.wa
    assert isinstance(template, wt.ProductOrderTomorrowV3)
    assert template.payload == f"arrive:{order.id}"


def test_once_live_a_delivery_still_gets_v2(db, monkeypatch):
    # The button says «לאסוף»; a delivery has nothing to come for.
    monkeypatch.setattr(outbox, "PICKUP_CONFIRM_LIVE", True)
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


def _meta_refuses_v3(monkeypatch, status, code=None):
    """Meta answers `status` to v3 (still in review, or rejected) and accepts v2."""
    sent = []

    def fake_wa(to, template, test_cause=False):
        sent.append(template)
        if isinstance(template, wt.ProductOrderTomorrowV3):
            return whatsapp.WhatsAppSendResult(
                outcome="failed", ok=False, http_status=status, error_code=code
            )
        return whatsapp.WhatsAppSendResult(outcome="accepted", ok=True, http_status=200)

    monkeypatch.setattr(outbox.whatsapp, "send_template_result", fake_wa)
    return sent


def test_the_button_is_live_by_sapirs_word():
    # Sapir 15/12 23:09: «תניח שמטא אישרה».
    assert outbox.PICKUP_CONFIRM_LIVE is True


def test_a_v3_meta_has_not_approved_falls_back_to_v2_at_once(db, monkeypatch):
    monkeypatch.setattr(outbox, "PICKUP_CONFIRM_LIVE", True)
    monkeypatch.setattr(outbox, "PICKUP_CANT_LIVE", False)
    sent = _meta_refuses_v3(monkeypatch, 404)
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert [type(t) for t in sent] == [
        wt.ProductOrderTomorrowV3,
        wt.ProductOrderTomorrowV2,
    ]
    assert outcome_of(db, row) == ("sent", None, 0)


@pytest.mark.parametrize(
    ("status", "code"), [(503, None), (429, None), (400, 131056), (400, 130429)]
)
def test_a_meta_outage_on_v3_is_retried_not_downgraded(db, monkeypatch, status, code):
    # 503 = Meta down, 429 or a 400 with these codes = too many messages: all
    # pass, so v3 is tried again later.
    monkeypatch.setattr(outbox, "PICKUP_CONFIRM_LIVE", True)
    monkeypatch.setattr(outbox, "PICKUP_CANT_LIVE", False)
    sent = _meta_refuses_v3(monkeypatch, status, code)
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "day_before", "whatsapp")
    outbox.dispatch_due(db)
    assert [type(t) for t in sent] == [wt.ProductOrderTomorrowV3]
    assert outcome_of(db, row) == ("pending", "provider", 1)  # retried later, still v3


# --- the tap ------------------------------------------------------------------


def test_a_tap_marks_the_order_once_and_thanks_her(db, monkeypatch):
    sent = _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    assert arrival.confirm_from_tap(db, _tap(order)) == "confirmed"
    db.refresh(order)
    first = order.arrival_confirmed_at
    assert first is not None
    # a second tap answers the same and keeps the first time
    assert (
        arrival.confirm_from_tap(db, _tap(order, message_id="wamid.tap02")) == "already"
    )
    db.refresh(order)
    assert order.arrival_confirmed_at == first
    assert [to for to, _, _ in sent] == [PHONE_STORED, PHONE_STORED]
    assert "יודע שאתם מגיעים" in sent[0][1]
    assert str(order.status) == "confirmed"  # a fact, not a transition


def test_a_ready_order_can_be_confirmed_too(db, monkeypatch):
    _texts(monkeypatch)
    order = stored_order(db, Shop(db), "ready")
    assert arrival.confirm_from_tap(db, _tap(order)) == "confirmed"


def test_a_tap_from_another_phone_marks_nothing(db, monkeypatch):
    sent = _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    assert arrival.confirm_from_tap(db, _tap(order, phone=OTHER_PHONE)) == "wrong_phone"
    db.refresh(order)
    assert order.arrival_confirmed_at is None
    assert sent == []


def test_a_closed_order_is_not_marked_and_she_gets_the_link(db, monkeypatch):
    sent = _texts(monkeypatch)
    order = stored_order(db, Shop(db), "cancelled", idempotency_key="k-closed-1")
    assert arrival.confirm_from_tap(db, _tap(order)) == "not_open"
    db.refresh(order)
    assert order.arrival_confirmed_at is None
    ((_, body, _),) = sent
    assert "כבר לא פעילה" in body


def test_a_foreign_or_broken_payload_is_ignored(db, monkeypatch):
    sent = _texts(monkeypatch)
    assert arrival.confirm_from_tap(db, _tap("something-else")) == "not_ours"
    assert arrival.confirm_from_tap(db, _tap("arrive:not-a-uuid")) == "not_ours"
    unknown = "arrive:00000000-0000-0000-0000-000000000000"
    assert arrival.confirm_from_tap(db, _tap(unknown)) == "unknown_order"
    assert sent == []


# --- through the webhook ------------------------------------------------------


@pytest.fixture
def webhook_settings(monkeypatch):
    # REUSES: tests/test_meh4432_order_destination_verify.py webhook_settings.
    from app.routers import whatsapp_webhook

    monkeypatch.setattr(
        whatsapp_webhook.settings, "whatsapp_app_secret", hook.FAKE_APP_SECRET
    )


def _post(client, message):
    body = json.dumps(
        {
            "object": "whatsapp_business_account",
            "entry": [
                {
                    "id": "WBA",
                    "changes": [
                        {
                            "field": "messages",
                            "value": {
                                "messaging_product": "whatsapp",
                                "metadata": {"phone_number_id": "PNI"},
                                "messages": [message],
                            },
                        }
                    ],
                }
            ],
        }
    ).encode()
    return client.post(
        "/webhook/whatsapp",
        content=body,
        headers={
            "X-Hub-Signature-256": hook._sign(body),
            "Content-Type": "application/json",
        },
    )


def test_a_signed_tap_marks_the_order_and_skips_the_after_hours_reply(
    client, db, webhook_settings, monkeypatch
):
    _texts(monkeypatch)
    order = stored_order(db, Shop(db), "confirmed")
    response = _post(client, _tap(order, message_id="wamid.hooktap"))
    assert response.status_code == 200
    db.expire_all()
    db.refresh(order)
    assert order.arrival_confirmed_at is not None
    inbound = db.query(InboundMessage).filter_by(meta_message_id="wamid.hooktap").one()
    assert inbound.bot_replied is True  # the watchdog will not answer a tap


def test_the_business_reads_it_on_its_order_list(
    client,
    db,
    monkeypatch,
    flag_on,  # noqa: F811
):
    _texts(monkeypatch)
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    url = "/producers/me/product-orders"
    (before,) = client.get(url, headers=shop.headers).json()["orders"]
    assert before["arrival_confirmed_at"] is None
    arrival.confirm_from_tap(db, _tap(order))
    (after,) = client.get(url, headers=shop.headers).json()["orders"]
    assert after["arrival_confirmed_at"] is not None
