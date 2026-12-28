"""MEH-3684: a guest who proved her phone with a WhatsApp code on this device
orders again to the same phone without a code, for 30 days.

The cells:
- the cookie: set only when a guest's code was spent by this order, with the
  attributes a proof needs; never on a replay, a refused order, a codeless
  order or a signed-in buyer's;
- it proves: the same phone, on both buyer routes;
- it does not prove: another phone, past 30 days, forged, junk, a row that was
  never spent, a signed-in buyer, the AI app;
- it is cancelled by: a no-show, «הסר» after the code, account deletion; the
  4th codeless order in an hour asks again;
- POST /product-orders/phone-known says what the order route will do.

The cookie is Secure and TestClient speaks http, so it is passed by hand.
"""

import uuid
from datetime import timedelta
from http.cookies import SimpleCookie

import pytest
from fastapi import BackgroundTasks
from joserfc import jwt as jose_jwt

from app.models import InboundMessage
from app.models.product_orders import ProductOrder, ProductOrderPhoneCode
from app.services import product_order_device as device
from app.services.email_link_token import _link_key, sign_link
from app.services.product_order_create import create_order
from app.services.product_order_privacy import release_buyer_orders
from app.services.user_deletion import delete_user_and_data
from app.schemas.product_order_buy import OrderCreateIn
from app.utils.clock import utc_now
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    OTHER_PHONE,
    PHONE,
    PHONE_STORED,
    Shop,
    flag_on,
    send,
    sent,
    slot_of,
    stored_order,
    valid_order_payload,
)
from test_meh4390_custom_requests import _body as custom_body
from test_meh4390_custom_requests import _shop as custom_shop
from tests.conftest import auth_header, make_user

pytestmark = pytest.mark.usefixtures("flag_on")


def _cookie_of(res) -> str | None:
    jar: SimpleCookie = SimpleCookie()
    for line in res.headers.get_list("set-cookie"):
        jar.load(line)
    return jar[device.COOKIE].value if device.COOKIE in jar else None


def _with(cookie: str, extra: dict | None = None) -> dict:
    return {"Cookie": f"{device.COOKIE}={cookie}", **(extra or {})}


def _again(client, shop, cookie, headers=None, **over):
    """A second order with no code."""
    body = valid_order_payload(shop, slot_of(client, shop), None, **over)
    return client.post("/product-orders", json=body, headers=_with(cookie, headers))


def _known(client, cookie, phone=PHONE, headers=None) -> bool:
    res = client.post(
        "/product-orders/phone-known",
        json={"phone": phone},
        headers=_with(cookie, headers),
    )
    assert res.status_code == 200, res.text
    assert res.headers["Cache-Control"] == "no-store"
    return res.json()["known"]


@pytest.fixture
def remembered(client, db, sent):  # noqa: F811
    """A shop, and the cookie a guest got for one order sent with a code."""
    shop = Shop(db)
    res = send(client, shop, sent)
    assert res.status_code == 201, res.text
    cookie = _cookie_of(res)
    assert cookie
    return shop, cookie


def _spent(db) -> ProductOrderPhoneCode:
    db.expire_all()
    return db.query(ProductOrderPhoneCode).filter_by(phone=PHONE_STORED).one()


# --- the cookie ---------------------------------------------------------------


def test_the_cookie_is_httponly_lax_scoped_and_holds_no_phone(client, db, sent):  # noqa: F811
    res = send(client, Shop(db), sent)
    (line,) = [
        c
        for c in res.headers.get_list("set-cookie")
        if c.startswith(f"{device.COOKIE}=")
    ]
    low = line.lower()
    for attribute in (
        "httponly",
        "secure",
        "samesite=lax",
        "path=/api/product-orders",
        "max-age=2592000",
    ):
        assert attribute in low
    assert "domain=" not in low
    # Signed, not encrypted: what is inside is the row id and nothing else.
    claims = jose_jwt.decode(_cookie_of(res), _link_key(), algorithms=["HS256"]).claims
    assert claims == {"sub": str(_spent(db).id), "scope": "order-phone-device"}


def test_a_second_order_to_the_same_phone_needs_no_code(client, db, remembered):
    shop, cookie = remembered
    assert _known(client, cookie) is True
    res = _again(client, shop, cookie)
    assert res.status_code == 201, res.text
    # Counted from the code: a codeless order renews nothing.
    assert _cookie_of(res) is None


def test_without_the_cookie_the_same_order_is_refused(client, remembered):
    shop, _ = remembered
    body = valid_order_payload(shop, slot_of(client, shop), None)
    assert client.post("/product-orders", json=body).status_code == 422


def test_a_custom_request_sets_and_honours_the_cookie(client, db, remembered):
    _, cookie = remembered
    shop = custom_shop(db)
    body = custom_body(shop, None)
    assert client.post("/product-orders/custom", json=body).status_code == 422
    res = client.post("/product-orders/custom", json=body, headers=_with(cookie))
    assert res.status_code == 201, res.text
    assert _cookie_of(res) is None


def test_a_custom_request_with_a_code_sets_the_cookie(client, db, sent):  # noqa: F811
    from _test_meh3263_order_route__common import code_for

    shop = custom_shop(db)
    body = custom_body(shop, code_for(client, shop, sent))
    cookie = _cookie_of(client.post("/product-orders/custom", json=body))
    assert cookie
    assert _known(client, cookie) is True


def test_no_cookie_on_a_replay_or_a_refused_order(client, db, sent):  # noqa: F811
    from _test_meh3263_order_route__common import code_for

    shop = Shop(db)
    slot = slot_of(client, shop)
    code = code_for(client, shop, sent)
    gone = valid_order_payload(
        shop, (utc_now() + timedelta(days=300)).isoformat(), code
    )
    refused = client.post("/product-orders", json=gone)
    assert refused.status_code == 409, refused.text
    assert _cookie_of(refused) is None

    body = valid_order_payload(shop, slot, code)
    first = client.post("/product-orders", json=body)
    assert first.status_code == 201, first.text
    assert _cookie_of(first)
    replay = client.post("/product-orders", json=body)
    assert replay.status_code == 201, replay.text
    assert replay.json()["id"] == first.json()["id"]
    assert _cookie_of(replay) is None


# --- what does not prove a phone ----------------------------------------------


def test_another_phone_still_needs_a_code(client, remembered):
    shop, cookie = remembered
    assert _known(client, cookie, OTHER_PHONE) is False
    assert _again(client, shop, cookie, phone=OTHER_PHONE).status_code == 422


@pytest.mark.parametrize(
    ("age", "status"),
    [
        (timedelta(days=30, minutes=1), 422),
        (timedelta(days=29, hours=23), 201),
    ],
)
def test_the_device_is_remembered_for_thirty_days(client, db, remembered, age, status):
    shop, cookie = remembered
    _spent(db).used_at = utc_now() - age
    db.commit()
    assert _known(client, cookie) is (status == 201)
    assert _again(client, shop, cookie).status_code == status


def test_a_forged_or_junk_cookie_proves_nothing(client, db, remembered):
    shop, cookie = remembered
    head, claims, signature = cookie.split(".")
    row_id = str(_spent(db).id)
    other = sign_link("order-phone-device", str(uuid.uuid4()))
    for bad in (
        "",
        ".",
        "junk",
        row_id,
        f"{row_id}.",
        f"{head}.{claims}.{'0' * len(signature)}",
        # Another row's id under this cookie's signature.
        f"{head}.{other.split('.')[1]}.{signature}",
        # Signed by us, for another use, or for a row that is not there.
        sign_link("weekly-summary", row_id),
        other,
    ):
        assert _known(client, bad) is False, bad
        assert _again(client, shop, bad).status_code == 422, bad
    # A header can carry bytes a str compare would raise on.
    assert device.proves(db, f"{head}.{claims}.é{signature}", PHONE_STORED) is False


def test_a_code_that_was_sent_but_never_spent_proves_nothing(client, db, remembered):
    shop, cookie = remembered
    _spent(db).used_at = None
    db.commit()
    assert _again(client, shop, cookie).status_code == 422


def test_a_signed_in_buyer_gets_no_cookie_and_uses_none(client, db, remembered, sent):  # noqa: F811
    shop, cookie = remembered
    headers = auth_header(make_user(db))
    assert _known(client, cookie, headers=headers) is False
    assert _again(client, shop, cookie, headers).status_code == 422
    res = send(client, shop, sent, headers=headers)
    assert res.status_code == 201, res.text
    assert _cookie_of(res) is None


def test_a_caller_that_passes_no_device_still_needs_a_code(client, db, remembered):
    """The AI app and the weekly repeat call create_order without `device`."""
    from fastapi import HTTPException

    shop, _ = remembered
    body = OrderCreateIn(**valid_order_payload(shop, slot_of(client, shop), None))
    with pytest.raises(HTTPException) as refused:
        create_order(db, body, None, via_app="Claude")
    assert refused.value.status_code == 422


# --- what cancels it ----------------------------------------------------------


def test_a_no_show_after_the_code_asks_for_a_code_again(client, db, remembered):
    shop, cookie = remembered
    old = _spent(db).used_at - timedelta(days=1)
    stored_order(db, shop, status="no_show", closed_at=old)
    assert _known(client, cookie) is True  # before the code: already answered for
    order = db.query(ProductOrder).filter_by(status="pending").one()
    order.status = "no_show"
    order.closed_at = utc_now()
    db.commit()
    assert _known(client, cookie) is False
    assert _again(client, shop, cookie).status_code == 422


@pytest.mark.parametrize(
    ("written", "known"),
    [
        (("הסר", 1), False),
        ((" הסר ", 1), False),
        (("הסר\n", 1), False),
        (("הסר", -1), True),
        (("תודה רבה", 1), True),
    ],
)
def test_an_opt_out_counts_only_when_written_after_the_code(
    client, db, remembered, written, known
):
    _, cookie = remembered
    body, minutes_after = written
    db.add(
        InboundMessage(
            from_phone=PHONE_STORED,
            body=body,
            received_at=_spent(db).used_at + timedelta(minutes=minutes_after),
            meta_message_id=f"wamid.{uuid.uuid4().hex}",
        )
    )
    db.commit()
    assert _known(client, cookie) is known


def test_deleting_the_account_on_the_phone_forgets_its_devices(client, db, remembered):
    shop, cookie = remembered
    user = make_user(db)
    user.phone, user.phone_verified_at = PHONE_STORED, utc_now()
    db.commit()
    release_buyer_orders(db, user.id)
    db.commit()
    assert db.query(ProductOrderPhoneCode).count() == 0
    assert _again(client, shop, cookie).status_code == 422


def test_an_unproved_number_on_a_deleted_account_ends_the_device_only(
    client, db, remembered
):
    """The device asks for a code again; the codes sent to the number still
    count, so deleting accounts buys nobody more codes to it."""
    _, cookie = remembered
    user = make_user(db)
    user.phone = PHONE_STORED  # typed, never proved
    db.commit()
    delete_user_and_data(db, user, BackgroundTasks(), context="test")
    assert _known(client, cookie) is False
    assert db.query(ProductOrderPhoneCode).filter_by(phone=PHONE_STORED).count() == 1


def test_deleting_an_account_with_a_typed_number_keeps_its_opt_out(
    client, db, remembered
):
    """Deleting an account erases the messages from the number typed on it. The
    latest «הסר» of a number the account never proved stays (MEH-4900), and the
    device it ended stays ended."""
    _, cookie = remembered
    for minutes, body in ((1, "שלום"), (2, "הסר")):
        db.add(
            InboundMessage(
                from_phone=PHONE_STORED,
                body=body,
                received_at=_spent(db).used_at + timedelta(minutes=minutes),
                meta_message_id=f"wamid.{uuid.uuid4().hex}",
            )
        )
    user = make_user(db)
    user.phone = PHONE_STORED  # typed, never proved
    db.commit()
    assert _known(client, cookie) is False
    delete_user_and_data(db, user, BackgroundTasks(), context="test")
    assert [m.body for m in db.query(InboundMessage)] == ["הסר"]
    assert _known(client, cookie) is False


def test_the_fourth_codeless_order_in_an_hour_asks_for_a_code(client, db, remembered):
    shop, cookie = remembered
    statuses = []
    for _ in range(4):
        # Closed at once, so the open-order limit is not what answers.
        db.query(ProductOrder).filter_by(status="pending").update(
            {"status": "cancelled", "closed_at": utc_now()}
        )
        db.commit()
        statuses.append((_known(client, cookie), _again(client, shop, cookie)))
    # `known` and the order route agree at every step.
    assert all(k is (r.status_code == 201) for k, r in statuses)
    # The first order (with the code) is one of the three allowed in the hour.
    assert [r.status_code for _, r in statuses] == [201, 201, 422, 422]
