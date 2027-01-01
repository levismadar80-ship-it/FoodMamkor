"""
Module:   test_order_phone_code_not_sent
Purpose:  A phone code that WhatsApp did not take (Refs MEH-4467, 27/12/2026):
          it does not count against the phone or the site's day, and the code
          that did arrive before it still works. The same second half for the
          business's own code (claim_phone_code), which already did not count.
Touches:  The test DB via `client` + `db`. `send_template` is replaced; the
          real `_send_whatsapp_otp` and routes run.
Does NOT: test the caps themselves (tests/_test_meh3263_order_route__p01.py).
History:  MEH-4467 (creation, 27/12/2026).
"""

import pytest

from app.models.product_orders import ProductOrderPhoneCode
from app.routers import producer_me_review as sender
from app.routers import product_order_buyer as buyer_module
from app.services import product_order_phone as phone_codes
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixture
    PHONE,
    Shop,
    flag_on,
    slot_of,
    valid_order_payload,
)
from tests.conftest import auth_header, make_producer, make_user


class _WhatsApp:
    up = True
    code = ""


@pytest.fixture
def whatsapp(monkeypatch):
    state = _WhatsApp()

    def send(_phone, template, test_cause=False):
        if state.up:
            state.code = template.code
        return state.up

    monkeypatch.setattr(buyer_module.whatsapp, "is_configured", lambda: True)
    monkeypatch.setattr(sender, "whatsapp_is_configured", lambda: True)
    monkeypatch.setattr(sender, "send_template", send)
    return state


def _ask(client, shop):
    body = {"producer_id": shop.id, "phone": PHONE}
    return client.post("/product-orders/phone-code", json=body)


def test_codes_that_did_not_go_out_do_not_count(client, db, flag_on, whatsapp):  # noqa: F811
    shop = Shop(db)
    whatsapp.up = False
    for _ in range(phone_codes.CODES_PER_PHONE_PER_HOUR):
        assert _ask(client, shop).status_code == 503
    assert db.query(ProductOrderPhoneCode).count() == 0
    whatsapp.up = True
    assert _ask(client, shop).status_code == 200


def test_the_code_that_arrived_works_after_a_failed_resend(
    client,
    db,
    flag_on,  # noqa: F811
    whatsapp,
):
    shop = Shop(db)
    assert _ask(client, shop).status_code == 200
    whatsapp.up = False
    assert _ask(client, shop).status_code == 503
    body = valid_order_payload(shop, slot_of(client, shop), whatsapp.code)
    res = client.post("/product-orders", json=body)
    assert res.status_code == 201, res.text


def test_the_business_code_that_arrived_works_after_a_failed_resend(
    client, db, whatsapp
):
    producer = make_producer(db, name="חוות בדיקה")
    producer.phone = PHONE
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    me, headers = "/producers/me/verify-phone", auth_header(owner)
    assert client.post(me, headers=headers).status_code == 200
    first = whatsapp.code
    whatsapp.up = False
    assert client.post(me, headers=headers).status_code == 503
    res = client.post(f"{me}/confirm", json={"code": first}, headers=headers)
    assert res.status_code == 200, res.text


def test_a_new_business_code_replaces_the_one_before(client, db, whatsapp):
    producer = make_producer(db, name="חוות בדיקה")
    producer.phone = PHONE
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    me, headers = "/producers/me/verify-phone", auth_header(owner)
    assert client.post(me, headers=headers).status_code == 200
    first = whatsapp.code
    while whatsapp.code == first:
        assert client.post(me, headers=headers).status_code == 200
    res = client.post(f"{me}/confirm", json={"code": first}, headers=headers)
    assert res.status_code == 400
