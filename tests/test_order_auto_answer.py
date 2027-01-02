"""
Module:   test_order_auto_answer
Purpose:  A buyer with an open order who writes to our WhatsApp number gets one
          answer with the link to that order; nobody else does.
Touches:  the test database, through the real signed webhook (the send is
          replaced).
Does NOT: test the after-hours answer (test_auto_reply_watchdog and its kin).
Related:  backend/app/services/product_order_auto_answer.py
History:  MEH-4467 (creation)
"""

import json
import uuid
from datetime import timedelta

import pytest

from app.config import settings
from app.models import InboundMessage
from app.services import auto_reply_watchdog, whatsapp
from app.services import product_order_auto_answer as auto
from app.services.product_order_facts import buyer_link
from _test_meh3263_order_route__common import (  # noqa: F401
    PHONE_STORED,
    Shop,
    buyer_module,
    flag_on,
)
from tests.test_meh3296_order_notifications import due_order
from tests.test_meh_509_pr2c_webhook import FAKE_APP_SECRET, _sign


@pytest.fixture(autouse=True)
def replies(monkeypatch):
    monkeypatch.setattr(settings, "whatsapp_app_secret", FAKE_APP_SECRET)
    sent = []

    def send(to, body, test_cause=False):
        sent.append((to, body, test_cause))
        return True

    monkeypatch.setattr(whatsapp, "send_text", send)
    # Every module the webhook answers through holds its own copy.
    for module in ("routers.whatsapp_webhook", "services.alert_reply", "services.alert_sends"):
        monkeypatch.setattr(f"app.{module}.send_text", send)
    return sent


def _write(client, body="מתי אפשר לבוא?", sender=PHONE_STORED, **message):
    message = {
        "from": sender,
        "id": f"wamid.{uuid.uuid4()}",
        "type": "text",
        "text": {"body": body},
        **message,
    }
    change = {"field": "messages", "value": {"messages": [message]}}
    raw = json.dumps({"entry": [{"id": "1", "changes": [change]}]}).encode()
    answer = client.post(
        "/webhook/whatsapp", content=raw, headers={"X-Hub-Signature-256": _sign(raw)}
    )
    assert answer.status_code == 200
    return message["id"]


@pytest.mark.parametrize("status", ["pending", "change_proposed", "confirmed", "ready"])
def test_a_buyer_with_an_open_order_gets_its_link(db, client, replies, status):
    order = due_order(db, Shop(db), status)
    _write(client)
    ((to, body, test_cause),) = replies
    assert to == PHONE_STORED and test_cause is False
    assert body.startswith("שלום, זו תשובה אוטומטית.")
    assert order.producer.name in body and buyer_link(order) in body


def test_one_answer_for_a_run_of_messages(db, client, replies):
    due_order(db, Shop(db), "confirmed")
    for _ in range(3):
        _write(client)
    assert len(replies) == 1


def test_the_after_hours_answer_does_not_follow(db, client, replies):
    due_order(db, Shop(db), "confirmed")
    ids = [_write(client), _write(client)]
    rows = db.query(InboundMessage).filter(InboundMessage.meta_message_id.in_(ids))
    assert [r.bot_replied for r in rows] == [True, True]


@pytest.mark.parametrize("status", ["handed", "cancelled", "declined", "expired"])
def test_no_open_order_leaves_it_to_the_usual_answer(db, client, replies, status):
    due_order(db, Shop(db), status)
    wamid = _write(client)
    assert replies == []
    row = db.query(InboundMessage).filter_by(meta_message_id=wamid).one()
    assert row.bot_replied is False


def test_another_phone_never_gets_the_link(db, client, replies):
    due_order(db, Shop(db), "confirmed")
    _write(client, sender="972529999999")
    assert replies == []


def test_a_foreign_number_that_looks_like_hers_gets_nothing(db, client, replies):
    """Without the country code Meta always sends, the same digits are a phone
    in another country."""
    due_order(db, Shop(db), "confirmed")
    _write(client, sender=PHONE_STORED.removeprefix("972"))
    assert replies == []


def _slot(**ago):
    start = auto.utc_now() - timedelta(**ago)
    return {"slot_start": start, "slot_end": start + timedelta(hours=1)}


def test_an_order_nobody_closed_does_not_count_for_ever(db, client, replies):
    due_order(db, Shop(db), "confirmed", **_slot(days=5))
    _write(client)
    assert replies == []
    fresh = due_order(db, Shop(db), "confirmed")
    _write(client)
    assert buyer_link(fresh) in replies[0][1]


def test_of_two_orders_the_nearest_is_linked(db, client, replies):
    shop = Shop(db)
    near = due_order(db, shop, "confirmed", **_slot(hours=2))
    due_order(db, shop, "confirmed", **_slot(days=-7))
    _write(client)
    assert buyer_link(near) in replies[0][1]


def test_the_answer_is_claimed_before_it_is_sent(db, client, monkeypatch):
    """So a second message in the same second does not send another."""
    due_order(db, Shop(db), "confirmed")
    seen = []

    def send(*a, **k):
        db.expire_all()
        seen.append(
            auto_reply_watchdog.answered_lately(
                db, PHONE_STORED, auto.ANSWER_NAME, auto.utc_now()
            )
        )
        return True

    monkeypatch.setattr(whatsapp, "send_text", send)
    _write(client)
    assert seen == [True]


def test_a_text_that_is_not_text_still_answers_meta(db, client, replies):
    due_order(db, Shop(db), "confirmed")
    _write(client, text={"body": 5})


def test_orders_at_two_businesses_name_neither(db, client, replies):
    due_order(db, Shop(db), "confirmed")
    due_order(db, Shop(db), "pending")
    _write(client)
    assert replies == []


def test_an_order_the_business_typed_in_is_not_answered(db, client, replies):
    due_order(db, Shop(db), "confirmed", source="owner")
    _write(client)
    assert replies == []


@pytest.mark.parametrize(
    "message",
    [
        {"type": "reaction", "reaction": {"emoji": "👍"}},
        {"type": "sticker"},
        {"type": "button", "button": {"payload": "arrive:x"}},
        {"text": {"body": "הסר"}},
    ],
)
def test_what_is_not_a_question_gets_no_answer(db, client, replies, message):
    due_order(db, Shop(db), "confirmed")
    _write(client, **message)
    assert replies == []


def test_a_voice_message_is_answered(db, client, replies):
    due_order(db, Shop(db), "confirmed")
    _write(client, type="audio", audio={"id": "1"})
    assert len(replies) == 1


def test_an_english_buyer_is_answered_in_english(db, client, replies):
    due_order(db, Shop(db), "confirmed", buyer_locale="en")
    _write(client)
    assert replies[0][1].startswith("Hello, this is an automatic reply.")


def test_a_send_that_fails_is_not_remembered_as_an_answer(db, client, monkeypatch):
    due_order(db, Shop(db), "confirmed")
    monkeypatch.setattr(whatsapp, "send_text", lambda *a, **k: False)
    _write(client)
    now = auto.utc_now()
    lately = auto_reply_watchdog.answered_lately(
        db, PHONE_STORED, auto.ANSWER_NAME, now
    )
    assert lately is False
