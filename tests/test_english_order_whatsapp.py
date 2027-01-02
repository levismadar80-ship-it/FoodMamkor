"""
Module:   test_english_order_whatsapp
Purpose:  A buyer who ordered on the English site gets the order's WhatsApp
          messages in English, and still gets them in Hebrew while Meta
          refuses an English one.
Touches:  the test database, through the real outbox and the real button tap
          (the sends to Meta are replaced).
Does NOT: ask Meta: which translations it approved is read in WhatsApp Manager.
Related:  backend/app/services/product_order_buyer_whatsapp.py,
          whatsapp_template_bodies.py (_EN), product_order_arrival.py,
          tests/test_english_order_emails.py (the emails)
History:  MEH-4467 (creation)
"""

import re
from datetime import timedelta

import pytest

from app.services import product_order_arrival as arrival
from app.services import product_order_outbox as outbox
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from app.services.product_order_buyer_whatsapp import buyer_templates
from app.services.whatsapp_template_bodies import (
    META_BODIES_BY_LANGUAGE,
    META_BUTTONS_BY_LANGUAGE,
)
from _test_meh3263_order_route__common import (  # noqa: F401
    PHONE,
    Shop,
    buyer_module,
    flag_on,
    sent,
)
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.test_english_order_emails import HEBREW, NAME, WAYS, _order
from tests.test_meh3296_order_notifications import Wire, owe_now

ENGLISH = META_BODIES_BY_LANGUAGE["en"]
# Every WhatsApp of an order to its buyer, with the status it goes out in; the
# one of pickup day has its own test below (it is owed only in its own hours).
KINDS = {
    "confirmed": "confirmed",
    "change_proposed": "change_proposed",
    "day_before": "confirmed",
    "ready": "ready",
    "closed": "cancelled",
    "late": "confirmed",
    "items_removed": "confirmed",
    "edited": "ready",
    "change_answered": "confirmed",
    "shipped": "handed",
    "review_request": "handed",
}
# A parcel and an open hour have no hour to be late for (NO_HOUR_DETAIL).
NO_HOUR = {("late", "shipping"), ("late", "open hour")}


@pytest.fixture(autouse=True)
def _all_on(order_messages_on):  # noqa: F811
    """Every template, those still switched off too (MEH-4467)."""


def _send(db, order, kind):
    if kind == "items_removed":  # none left off: nothing to tell (MEH-4467)
        order.removed_items = [
            {"name": "Sourdough", "variant_name": None, "qty": 1, "price_unit": "unit"}
        ]
    if kind == "late":  # no first hour: the delay is over (MEH-4467)
        order.late_from_start = order.slot_start
        order.handover_start = order.slot_start + timedelta(hours=1)
        order.handover_end = order.slot_end + timedelta(hours=1)
    if kind == "change_answered":
        order.change_answer = "accepted"
    row = owe_now(db, order, kind, "whatsapp")
    outbox.dispatch_due(db)
    db.refresh(row)
    return row


def _text(template):
    """The message as the buyer reads it."""
    body = META_BODIES_BY_LANGUAGE[template.send_language][template.name]
    fields = list(type(template).model_fields)
    return re.sub(
        r"\{\{(\d+)\}\}", lambda m: getattr(template, fields[int(m[1]) - 1]), body
    )


def _refusing(monkeypatch, refused, status=404):
    """Meta answers `status` to every template that `refused` picks."""
    tried = []

    def fake(to, template, test_cause=False):
        tried.append((template.name, template.send_language))
        ok = not refused(template)
        return whatsapp.WhatsAppSendResult(
            outcome="accepted" if ok else "failed",
            ok=ok,
            http_status=200 if ok else status,
        )

    monkeypatch.setattr(outbox.whatsapp, "send_template_result", fake)
    return tried


@pytest.mark.parametrize(
    ("kind", "way"),
    [(k, w) for k in KINDS for w in WAYS if (k, w) not in NO_HOUR],
)
def test_every_whatsapp_of_an_english_order_is_english(db, monkeypatch, kind, way):
    wire = Wire(monkeypatch)
    order = _order(db, KINDS[kind], **WAYS[way])
    row = _send(db, order, kind)
    assert row.outcome == "sent", (row.outcome, row.last_error)
    ((_, template, _),) = wire.wa
    text = _text(template)
    assert template.send_language == "en"
    assert not HEBREW.search(text) and NAME in text
    assert f"/en/order/{order.id}#t=" in text


def test_the_reminder_of_pickup_day_is_english_and_then_hebrew(db):
    order = _order(db, "confirmed")
    first, second = buyer_templates("day_of", order, NAME, "https://x", None)
    assert isinstance(first, wt.ProductOrderTodayV1)
    assert (first.send_language, second.send_language) == ("en", "he")
    assert first.fulfilment == "Pickup" and not HEBREW.search(_text(first))


def test_an_open_hour_and_a_known_address_are_said_in_english(db):
    order = _order(db, "confirmed", time_coordinated=True)
    first, *_ = buyer_templates("confirmed", order, NAME, "https://x", "הרצל 1, חיפה")
    assert first.fulfilment == "Pickup from הרצל 1, Haifa"
    assert first.day.endswith("(time to be set with the business)")


def test_a_parcel_gets_the_text_with_no_hours(db, monkeypatch):
    wire = Wire(monkeypatch)
    _send(db, _order(db, "confirmed", **WAYS["shipping"]), "confirmed")
    ((_, template, _),) = wire.wa
    assert template.name == "product_order_confirmed_parcel_v1"
    assert not re.search(r"\d\d:\d\d", _text(template))


@pytest.mark.parametrize("locale", ["he", None, "fr"])
def test_any_other_order_reads_hebrew(db, monkeypatch, locale):
    wire = Wire(monkeypatch)
    _send(db, _order(db, "confirmed", buyer_locale=locale), "confirmed")
    ((_, template, _),) = wire.wa
    assert template.send_language == "he"
    assert template.fulfilment.startswith("איסוף")


def test_while_meta_has_no_english_one_the_hebrew_goes_out(db, monkeypatch):
    tried = _refusing(monkeypatch, lambda t: t.send_language == "en")
    row = _send(db, _order(db, "cancelled"), "closed")
    assert row.outcome == "sent"
    assert tried == [
        ("product_order_closed_v1", "en"),
        ("product_order_closed_v1", "he"),
    ]


def test_an_english_reminder_without_buttons_comes_before_a_hebrew_one(db, monkeypatch):
    """v3 has no English, so it is skipped; the buyer is marked «asked» only
    when a message with a button went out."""
    tried = _refusing(monkeypatch, lambda t: isinstance(t, wt.ProductOrderTomorrowV4))
    order = _order(db, "confirmed")
    assert _send(db, order, "day_before").outcome == "sent"
    assert tried == [
        ("product_order_tomorrow_v4", "en"),
        ("product_order_tomorrow_v2", "en"),
    ]
    db.refresh(order)
    assert order.arrival_asked_at is None


def test_a_meta_outage_waits_and_does_not_turn_to_hebrew(db, monkeypatch):
    tried = _refusing(monkeypatch, lambda t: True, status=503)
    assert _send(db, _order(db, "confirmed"), "confirmed").outcome != "sent"
    assert tried == [("product_order_confirmed_v1", "en")]


@pytest.mark.parametrize("sender", ["send_template", "send_template_result"])
def test_meta_is_told_the_language_of_the_message(monkeypatch, sender):
    """Both senders: the language Meta gets is the message's, not the class's."""
    seen = []
    result = whatsapp.WhatsAppSendResult(outcome="accepted", ok=True, http_status=200)
    monkeypatch.setattr(whatsapp, "_is_configured", lambda: True)
    monkeypatch.setattr(whatsapp, "_blocked_outside_production", lambda *a: False)
    monkeypatch.setattr(whatsapp, "_links_to_production", lambda *a: False)
    monkeypatch.setattr(whatsapp, "_recipient_opted_out", lambda *a: False)
    monkeypatch.setattr(whatsapp, "_post", lambda p, **k: seen.append(p) or True)
    monkeypatch.setattr(
        whatsapp, "_post_result", lambda p, **k: seen.append(p) or result
    )
    hebrew = wt.ProductOrderClosedV1(business_name=NAME, link="https://x")
    for template in (hebrew.in_language("en"), hebrew):
        getattr(whatsapp, sender)("+972501234567", template)
    assert [p["template"]["language"]["code"] for p in seen] == ["en", "he"]
    assert seen[0]["template"]["components"] == seen[1]["template"]["components"]


def test_a_long_english_message_fits_metas_limit():
    long = "a" * 540
    message = wt.ProductOrderTomorrowV2(
        business_name=long,
        fulfilment=long,
        starts="10:00",
        ends="12:00",
        link="https://x",
    ).in_language("en")
    assert len(_text(message)) <= wt.WA_BODY_MAX_LEN
    assert _text(message).endswith("Thank you, the Mehamakor team")


def test_a_template_with_no_english_cannot_be_sent_in_english():
    with pytest.raises(KeyError):
        wt.ProducerWelcomeV3(producer_name=NAME).in_language("en")


@pytest.mark.parametrize("name", list(META_BUTTONS_BY_LANGUAGE["en"]))
def test_the_text_names_the_buttons_as_they_are_written(name):
    buttons = META_BUTTONS_BY_LANGUAGE["en"][name]
    assert len(buttons) == len(META_BUTTONS_BY_LANGUAGE["he"][name])
    for button in buttons:
        assert len(button) <= 25 and f'"{button}"' in ENGLISH[name]


@pytest.mark.parametrize(
    ("status", "payload_for", "says"),
    [
        ("confirmed", arrival.payload_for, "knows you're coming"),
        ("confirmed", arrival.cant_payload_for, "to set another time"),
        ("cancelled", arrival.payload_for, "is no longer active"),
    ],
)
def test_a_tap_is_answered_in_english(db, monkeypatch, status, payload_for, says):
    replies = []
    monkeypatch.setattr(
        whatsapp, "send_text", lambda to, body, **k: replies.append(body) or True
    )
    order = _order(db, status)
    tap = {
        "id": f"wamid.{order.id}",
        "from": str(order.customer_phone).lstrip("+"),
        "button": {"payload": payload_for(order)},
    }
    arrival.confirm_from_tap(db, tap)
    [reply] = replies
    assert says in reply and NAME in reply and not HEBREW.search(reply)


# --- the code that proves her phone ------------------------------------------


@pytest.mark.parametrize(
    ("language", "refused", "expected"),
    [
        ("en", (), ["en"]),
        ("en", ("en",), ["en", "he"]),
        (None, (), ["he"]),
        ("fr", (), ["he"]),
    ],
)
def test_the_phone_code_comes_in_the_language_of_the_page(
    monkeypatch, language, refused, expected
):
    from app.routers import producer_me_review as review
    from app.services import phone_code_send

    went = []

    def send(_to, template, test_cause=False):
        went.append((template.send_language, template.code))
        return template.send_language not in refused

    monkeypatch.setattr(phone_code_send, "send_template", send)
    assert phone_code_send._send_whatsapp_otp("+972501234567", "123456", language=language)
    assert went == [(lang, "123456") for lang in expected]


@pytest.mark.parametrize(
    ("page", "language"), [("?locale=en", "en"), ("?locale=xx", None), ("", None)]
)
def test_the_route_passes_on_the_page_it_was_asked_from(
    client, db, monkeypatch, flag_on, sent, page, language
):
    asked = []
    monkeypatch.setattr(
        buyer_module,
        "_send_whatsapp_otp",
        lambda *_, **given: asked.append(given["language"]) or True,
    )
    res = client.post(
        f"/product-orders/phone-code{page}",
        json={"producer_id": str(Shop(db).producer.id), "phone": PHONE},
    )
    assert res.status_code == 200, res.text
    assert asked == [language]
