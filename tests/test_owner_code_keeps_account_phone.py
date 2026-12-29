"""A person proves one number once. An owner who types the WhatsApp code sent
to her business's number, in the dashboard or while claiming a ready page,
holds that number: her account keeps it verified and her orders ask no code.

Seen by Sapir 29/12/2026: the dashboard stamped only the business, so the order
form asked for the same number again. Each flow had its own tests; none walked
from one to the other.
"""

from datetime import datetime, timezone

import pytest

from _test_meh3263_order_route__common import (  # noqa: F401
    OTHER_PHONE,
    PHONE,
    Shop,
    flag_on,
    slot_of,
    valid_order_payload,
)
from app.models import User
from app.models.product_orders import ProductOrder
from tests.conftest import auth_header, make_producer, make_user

CODE = "246810"
NUMBER = "0501234567"


@pytest.fixture(autouse=True)
def _known_code(monkeypatch):
    # MEH-2231's test-number path: a fixed code and no WhatsApp send.
    monkeypatch.setattr(
        "app.routers.producer_me_review._otp_test_code_for", lambda phone: CODE
    )


def _owner(db, *, account_phone=None, verified=False, business_phone=NUMBER):
    producer = make_producer(db, name="משק הבעלים")
    producer.phone = business_phone
    owner = make_user(db, role="producer", email="owner-proof@example.com")
    owner.producer_id = producer.id
    owner.is_producer = True
    owner.phone = account_phone
    owner.phone_verified_at = datetime.now(timezone.utc) if verified else None
    db.commit()
    return owner


def _prove_in_dashboard(client, owner, code=CODE):
    headers = auth_header(owner)
    sent = client.post("/producers/me/verify-phone", headers=headers)
    assert sent.status_code == 200, sent.text
    return client.post(
        "/producers/me/verify-phone/confirm", json={"code": code}, headers=headers
    )


def _order_without_a_code(client, db, owner, phone=PHONE):
    shop = Shop(db)
    body = valid_order_payload(shop, slot_of(client, shop), None, phone=phone)
    body.pop("code")
    return client.post("/product-orders", json=body, headers=auth_header(owner))


def _fresh(db, user) -> User:
    db.expire_all()
    return db.get(User, user.id)


@pytest.mark.parametrize("account_phone", [None, "+972501234567"])
def test_an_owner_who_proved_the_number_orders_without_a_code(
    client, db, flag_on, account_phone
):
    owner = _owner(db, account_phone=account_phone)
    assert _prove_in_dashboard(client, owner).status_code == 200
    me = _fresh(db, owner)
    assert me.phone_verified is True
    assert me.phone == (account_phone or NUMBER)
    assert me.whatsapp_consent_at is None  # proving a number is not alert consent
    res = _order_without_a_code(client, db, me)
    assert res.status_code == 201, res.text
    assert db.query(ProductOrder).one().user_id == owner.id


@pytest.mark.parametrize("verified", [True, False])
def test_another_number_on_the_account_is_left_alone(client, db, flag_on, verified):
    owner = _owner(db, account_phone=OTHER_PHONE, verified=verified)
    assert _prove_in_dashboard(client, owner).status_code == 200
    me = _fresh(db, owner)
    assert me.phone == OTHER_PHONE
    assert me.phone_verified is verified
    assert _order_without_a_code(client, db, me).status_code == 422


def test_a_wrong_code_proves_nothing(client, db):
    owner = _owner(db)
    assert _prove_in_dashboard(client, owner, code="000000").status_code == 400
    me = _fresh(db, owner)
    assert me.phone is None
    assert me.phone_verified is False


def test_a_partner_who_did_not_type_the_code_gets_nothing(client, db):
    owner = _owner(db)
    partner = make_user(db, role="producer", email="partner-proof@example.com")
    partner.producer_id = owner.producer_id
    db.commit()
    assert _prove_in_dashboard(client, owner).status_code == 200
    assert _fresh(db, partner).phone is None
