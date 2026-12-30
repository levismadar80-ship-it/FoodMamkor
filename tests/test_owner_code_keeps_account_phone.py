"""A person proves one number once. An owner who types the WhatsApp code sent
to her business's number, in the dashboard or while claiming a ready page,
holds that number: her account keeps it verified and her orders ask no code.

Seen by Sapir 29/12/2026: the dashboard stamped only the business, so the order
form asked for the same number again. Each flow had its own tests; none walked
from one to the other.
The other way round is the same proof (Sapir's card, 30/12/2026): a number she
verified on her account is not asked for again for her business.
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
from app.database import SessionLocal
from app.models import PhoneOtpToken, Producer, User
from app.models.product_orders import ProductOrder
from app.routers.users_me import _set_phone
from app.services import user_phone_verify
from app.utils.phone import canonical_il_msisdn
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


def test_an_account_already_proved_is_told_so_and_gets_no_code(client, db):
    """`verified` is what tells the card not to open a code box."""
    owner = _owner(db, account_phone=NUMBER, verified=True)
    owner.whatsapp_consent_at = datetime.now(timezone.utc)
    db.commit()
    sent = client.post("/users/me/verify-phone", headers=auth_header(owner))
    assert sent.status_code == 200, sent.text
    assert sent.json()["verified"] is True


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


def _count_codes(db) -> int:
    return db.query(PhoneOtpToken).count()


def test_a_number_verified_on_the_account_verifies_the_business_without_a_code(
    client, db
):
    owner = _owner(db, account_phone="+972501234567", verified=True)
    r = client.post("/producers/me/verify-phone", headers=auth_header(owner))
    assert r.status_code == 200, r.text
    assert r.json()["verified"] is True
    assert db.get(Producer, owner.producer_id).phone_verified is True
    assert _count_codes(db) == 0


@pytest.mark.parametrize(
    ("account_phone", "verified", "business_phone"),
    [
        (NUMBER, False, NUMBER),  # typed on the account, never proved
        (OTHER_PHONE, True, NUMBER),  # proved, another number
        ("031234567", True, "031234567"),  # not a mobile: no code ever proved it
    ],
)
def test_the_business_still_needs_a_code_otherwise(
    client, db, account_phone, verified, business_phone
):
    owner = _owner(
        db,
        account_phone=account_phone,
        verified=verified,
        business_phone=business_phone,
    )
    r = client.post("/producers/me/verify-phone", headers=auth_header(owner))
    assert r.status_code == 200, r.text
    assert "verified" not in r.json()
    assert db.get(Producer, owner.producer_id).phone_verified is False
    assert _count_codes(db) == 1


def test_a_partner_s_own_number_does_not_verify_the_business(client, db):
    owner = _owner(db, account_phone=NUMBER, verified=True)
    partner = make_user(db, role="producer", email="partner-proof@example.com")
    partner.producer_id = owner.producer_id
    db.commit()
    r = client.post("/producers/me/verify-phone", headers=auth_header(partner))
    assert "verified" not in r.json()
    assert db.get(Producer, owner.producer_id).phone_verified is False


# MEH-4467 security review: the mark says «this number was proved», so a number
# changed at the same moment must never inherit it. A verified number now also
# claims and verifies a business. `other` is the request that read the account
# before the first one committed.
@pytest.mark.parametrize("account_phone", [NUMBER, None])
def test_a_number_changed_while_a_code_was_checked_is_not_verified(db, account_phone):
    owner = _owner(db, account_phone=account_phone)
    with SessionLocal() as other:
        stale = other.get(User, owner.id)
        assert stale.phone == account_phone
        _set_phone(db, owner, OTHER_PHONE)
        db.commit()
        user_phone_verify.keep_proved_phone(other, stale, canonical_il_msisdn(NUMBER))
        other.commit()
    me = _fresh(db, owner)
    assert me.phone == OTHER_PHONE
    assert me.phone_verified_at is None


def test_the_account_s_own_code_does_not_verify_a_number_changed_meanwhile(
    db, monkeypatch
):
    owner = _owner(db, account_phone=NUMBER)
    sent = user_phone_verify.prepare_send(db, owner, fixed_code=CODE)
    assert sent.outcome == "send"
    with SessionLocal() as other:
        stale = other.get(User, owner.id)

        # The change lands between reading the account and marking it.
        def change_then_match(*args):
            db.query(User).filter(User.id == owner.id).update({"phone": OTHER_PHONE})
            db.commit()
            return True

        monkeypatch.setattr(
            user_phone_verify.one_time_secret, "code_matches", change_then_match
        )
        assert user_phone_verify.confirm(other, stale, CODE) is False
    assert _fresh(db, owner).phone_verified_at is None


def test_changing_the_number_takes_back_a_mark_written_meanwhile(db):
    owner = _owner(db, account_phone=NUMBER)
    with SessionLocal() as other:
        stale = other.get(User, owner.id)
        assert stale.phone_verified_at is None
        user_phone_verify.keep_proved_phone(db, owner, canonical_il_msisdn(NUMBER))
        db.commit()
        _set_phone(other, stale, OTHER_PHONE)
        other.commit()
    me = _fresh(db, owner)
    assert me.phone == OTHER_PHONE
    assert me.phone_verified_at is None
