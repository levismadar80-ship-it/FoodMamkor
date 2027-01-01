"""
Module:   test_order_buyer_not_reached
Purpose:  A buyer our messages do not reach (Refs MEH-4467, 27/12/2026): the
          business's order card says so (`buyer_not_reached`), and the buyer's
          own order page says that WhatsApp updates will not come
          (`whatsapp_off`).
Touches:  The test DB via `client` + `db`. The provider is replaced at
          whatsapp._post_result and email_service.send_email_result; the
          outbox, the routes and the opt-out rule are the real ones.
Does NOT: send anything to a number that opted out: that rule is
          whatsapp._recipient_opted_out, asserted here only to still hold.
History:  MEH-4467 (creation, 27/12/2026).

The cells: guest × (WhatsApp down · opted out · reached · still trying) ·
account buyer (the email arrived · it failed too) · after the hand-over time ·
the page of an opted-out number, open and closed.
"""

from datetime import timedelta

import pytest

import app.services.whatsapp as wa
from app.models import InboundMessage
from app.models.product_orders import ProductOrder
from app.services import product_order_outbox as outbox
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import (
    PHONE_STORED,
    Shop,
    send,
)
from tests._test_meh3263_order_route__common import flag_on as flag_on  # noqa: PLC0414
from tests._test_meh3263_order_route__common import sent as sent  # noqa: PLC0414
from tests.conftest import auth_header, make_user

OK = wa.WhatsAppSendResult(outcome="accepted", ok=True)
DOWN = wa.WhatsAppSendResult(outcome="failed", ok=False)


class _Provider:
    answer = OK
    email = True
    to: list[str] = []


@pytest.fixture
def provider(monkeypatch):
    state = _Provider()
    state.to = []

    def post(payload, **_):
        state.to.append(payload["to"])
        return state.answer

    monkeypatch.setattr(wa, "_is_configured", lambda: True)
    monkeypatch.setattr(wa, "_blocked_outside_production", lambda *_: False)
    monkeypatch.setattr(wa, "_post_result", post)
    return state


def _opt_out(db):
    db.add(InboundMessage(from_phone=PHONE_STORED, body="הסר", received_at=utc_now()))
    db.commit()


def _declined(client, db, shop, sent, headers=None):
    res = send(client, shop, sent, headers=headers)
    assert res.status_code == 201, res.text
    url = f"/producers/me/product-orders/{res.json()['id']}/decline"
    done = client.post(url, json={"note": "אזל הקמח"}, headers=shop.headers)
    assert done.status_code == 200, done.text
    return res.json()


def _dispatch(db, rounds=12):
    now = utc_now()
    for i in range(rounds):
        outbox.dispatch_due(db, now + timedelta(minutes=20 * i))
    db.expire_all()


def _card(client, shop):
    res = client.get("/producers/me/product-orders", headers=shop.headers)
    [order] = res.json()["orders"]
    return order["buyer_not_reached"]


def test_the_card_says_a_guest_was_not_reached(client, db, flag_on, sent, provider):
    shop = Shop(db)
    provider.answer = DOWN
    _declined(client, db, shop, sent)
    _dispatch(db, rounds=1)
    assert _card(client, shop) is False  # it is tried again: not yet
    _dispatch(db)
    assert _card(client, shop) is True


def test_an_opted_out_guest_gets_nothing_and_the_card_says_so(
    client, db, flag_on, sent, provider
):
    shop = Shop(db)
    _opt_out(db)
    _declined(client, db, shop, sent)
    _dispatch(db)
    assert PHONE_STORED not in provider.to
    assert _card(client, shop) is True


def test_a_guest_who_was_told_is_not_marked(client, db, flag_on, sent, provider):
    shop = Shop(db)
    _declined(client, db, shop, sent)
    _dispatch(db)
    assert PHONE_STORED in provider.to
    assert _card(client, shop) is False


@pytest.mark.parametrize("email_goes", [True, False])
def test_an_account_buyer_told_by_email_is_not_marked(
    client, db, flag_on, sent, provider, monkeypatch, email_goes
):
    outcome = "sent" if email_goes else "failed"
    monkeypatch.setattr(outbox, "_mail", lambda *_a, **_k: lambda: outcome)
    shop = Shop(db)
    provider.answer = DOWN
    buyer = make_user(db, email="buyer@example.com")
    _declined(client, db, shop, sent, headers=auth_header(buyer))
    _dispatch(db, rounds=24)
    assert _card(client, shop) is not email_goes


def test_after_the_hand_over_time_there_is_nobody_to_call(
    client, db, flag_on, sent, provider
):
    shop = Shop(db)
    provider.answer = DOWN
    _declined(client, db, shop, sent)
    _dispatch(db)
    order = db.query(ProductOrder).one()
    order.slot_start -= timedelta(days=30)
    order.slot_end -= timedelta(days=30)
    db.commit()
    assert _card(client, shop) is False


def test_the_buyers_page_says_that_updates_will_not_come(client, db, flag_on, sent):
    shop = Shop(db)
    first = send(client, shop, sent).json()
    assert first["whatsapp_off"] is False
    _opt_out(db)
    page = client.post("/product-orders/status", json={"token": first["status_token"]})
    assert page.json()["whatsapp_off"] is True
    url = f"/producers/me/product-orders/{first['id']}/decline"
    client.post(url, json={"note": "אזל הקמח"}, headers=shop.headers)
    page = client.post("/product-orders/status", json={"token": first["status_token"]})
    assert page.json()["whatsapp_off"] is False  # nothing more to update
