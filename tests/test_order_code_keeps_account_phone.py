"""A signed-in buyer who proves her phone with an order's WhatsApp code keeps
it on her account, verified, so her next order fills it in and asks no code
(Wolt / Shopify Shop Pay remember a phone once it is proved).

The order code is the same proof as POST /users/me/verify-phone: a WhatsApp
code to that number. Only an empty account phone, or the same number not yet
verified, is filled; a different number on the account is never replaced,
and WhatsApp alert consent is never set by an order."""

from datetime import datetime, timezone

from app.models import User
from app.models.product_orders import ProductOrder
from _test_meh3263_order_route__common import (  # noqa: F401
    OTHER_PHONE,
    PHONE,
    Shop,
    flag_on,
    send,
    sent,
    slot_of,
    valid_order_payload,
)
from tests.conftest import auth_header, make_user


def _codeless(client, shop, headers, phone=PHONE):
    body = valid_order_payload(shop, slot_of(client, shop), None, phone=phone)
    body.pop("code")
    return client.post("/product-orders", json=body, headers=headers)


def _fresh(db, user) -> User:
    db.expire_all()
    return db.get(User, user.id)


def test_a_proved_phone_lands_on_an_account_without_one(client, db, flag_on, sent):
    shop = Shop(db)
    user = make_user(db, email="nophone@example.com")
    assert user.phone is None
    headers = auth_header(user)
    assert send(client, shop, sent, headers, phone=PHONE).status_code == 201
    me = _fresh(db, user)
    assert me.phone_verified is True
    assert me.phone == "0501234567"
    assert me.whatsapp_consent_at is None  # an order is not alert consent
    # The next order needs no code.
    db.query(ProductOrder).update({"status": "cancelled"})
    db.commit()
    assert _codeless(client, shop, headers).status_code == 201


def test_the_same_unverified_number_becomes_verified(client, db, flag_on, sent):
    shop = Shop(db)
    user = make_user(db, email="sameph@example.com")
    user.phone = "0501234567"
    db.commit()
    assert send(client, shop, sent, auth_header(user), phone=PHONE).status_code == 201
    me = _fresh(db, user)
    assert me.phone == "0501234567"  # kept as she typed it in her profile
    assert me.phone_verified is True


def test_another_number_on_the_account_is_never_replaced(client, db, flag_on, sent):
    shop = Shop(db)
    for verified in (True, False):
        user = make_user(db, email=f"other{verified}@example.com")
        user.phone = OTHER_PHONE
        stamp = datetime.now(timezone.utc) if verified else None
        user.phone_verified_at = stamp
        db.commit()
        res = send(client, shop, sent, auth_header(user), phone=PHONE)
        assert res.status_code == 201, res.text
        me = _fresh(db, user)
        assert me.phone == OTHER_PHONE
        assert me.phone_verified is verified
        db.query(ProductOrder).update({"status": "cancelled"})
        db.commit()


def test_a_guest_order_touches_no_account(client, db, flag_on, sent):
    shop = Shop(db)
    user = make_user(db, email="bystander@example.com")
    assert send(client, shop, sent, phone=PHONE).status_code == 201
    assert _fresh(db, user).phone is None


def test_a_wrong_code_keeps_nothing(client, db, flag_on, sent):
    shop = Shop(db)
    user = make_user(db, email="wrong@example.com")
    client.post(
        "/product-orders/phone-code", json={"producer_id": shop.id, "phone": PHONE}
    )
    body = valid_order_payload(shop, slot_of(client, shop), "000000", phone=PHONE)
    res = client.post("/product-orders", json=body, headers=auth_header(user))
    assert res.status_code == 422, res.text
    assert _fresh(db, user).phone is None
