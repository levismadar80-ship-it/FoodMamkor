"""MEH-4432 (ADR-045 §2): an owner adds an order destination, and it waits
until the person on it confirms.

What is held here, by behaviour:
- an owner's add is unverified and owes no order until confirmed;
- WhatsApp: the code sent from the very number that was added confirms it;
  the same code from another number, a wrong code, or an expired one does
  not;
- email: the link's token confirms once; a bad, used or expired token is
  refused; a resend inside the cooldown sends no second email;
- an owner reaches only their own business, cannot resend a code for a
  confirmed destination, and a non-owner cannot use the routes.
"""

import json
import uuid
from datetime import timedelta

import pytest

from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.services import order_destination_outbox as lane
from app.services import order_destination_verify as verify
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_user
from tests.test_meh3263_order_route import Shop, stored_order
from tests import test_meh_509_pr2c_webhook as hook

STAFF_PHONE = "972529876543"
DESK_MAIL = "desk@example.com"
OUR_NUMBER = "972552553744"
URL = "/producers/me/order-destinations"


@pytest.fixture
def webhook_settings(monkeypatch):
    # REUSES: tests/test_meh_509_pr2c_webhook.py webhook_settings.
    from app.routers import whatsapp_webhook

    monkeypatch.setattr(
        whatsapp_webhook.settings, "whatsapp_app_secret", hook.FAKE_APP_SECRET
    )


@pytest.fixture
def wire(monkeypatch):
    out = {"text": [], "mail": []}
    monkeypatch.setattr(verify.whatsapp, "display_number", lambda: OUR_NUMBER)
    monkeypatch.setattr(
        verify.whatsapp,
        "send_text",
        lambda to, body, test_cause=False: out["text"].append((to, body)),
    )
    out["mail_outcome"] = "sent"

    def fake_mail(to, subject, body, **kw):
        out["mail"].append((to, subject, body))
        return out["mail_outcome"]

    monkeypatch.setattr(verify.email_service, "send_email_result", fake_mail)
    return out


def inbound(client, from_phone, body):
    payload = hook._build_text_payload(
        message_id=f"wamid.{uuid.uuid4().hex}", from_phone=from_phone, body=body
    )
    raw = json.dumps(payload).encode("utf-8")
    res = client.post(
        "/webhook/whatsapp", content=raw, headers={"X-Hub-Signature-256": hook._sign(raw)}
    )
    assert res.status_code == 200


def fresh(db, dest_id):
    db.expire_all()
    return db.get(ProducerOrderDestination, uuid.UUID(dest_id))


def add_whatsapp(client, shop):
    res = client.post(
        URL, json={"channel": "whatsapp", "address": "052-987-6543"}, headers=shop.headers
    )
    assert res.status_code == 201, res.text
    return res.json()


# What the person is told is kept about them, in full (MEH-4467).
PRIVACY = verify.PRIVACY_LINE.format(privacy_url=verify.privacy_url())
PRIVACY_PHONE = verify.PRIVACY_LINE_PHONE.format(privacy_url=verify.privacy_url())


def token_from(mail):
    return mail[-1][2].split("token=")[1].split()[0]


# --- WhatsApp -------------------------------------------------------------------


def test_an_owner_add_waits_and_owes_no_order(client, db, wire):
    shop = Shop(db)
    body = add_whatsapp(client, shop)
    assert body["destination"]["verified_at"] is None
    assert len(body["verify_code"]) == 6
    assert body["verify_link"].startswith(f"https://wa.me/{OUR_NUMBER}?text=")
    assert body["verify_code"] in body["verify_link"]
    order = stored_order(db, shop, "pending", idempotency_key=str(uuid.uuid4()))
    lane.owe_born(db, order, utc_now())
    db.commit()
    assert db.query(ProductOrderDestinationDelivery).count() == 0
    # Control: the same destination, once confirmed, is owed the next order.
    dest = fresh(db, body["destination"]["id"])
    verify.match_inbound(db, STAFF_PHONE, body["verify_code"])
    assert fresh(db, body["destination"]["id"]).verified_at is not None
    later = stored_order(db, shop, "pending", idempotency_key=str(uuid.uuid4()))
    lane.owe_born(db, later, utc_now())
    db.commit()
    owed = db.query(ProductOrderDestinationDelivery).all()
    assert [(r.order_id, r.destination_id) for r in owed] == [(later.id, dest.id)]


def test_the_code_from_the_added_number_confirms_it(
    client, db, wire, webhook_settings
):
    shop = Shop(db)
    body = add_whatsapp(client, shop)
    inbound(client, STAFF_PHONE, f"קוד: {body['verify_code']}")
    dest = fresh(db, body["destination"]["id"])
    assert dest.verified_at is not None and dest.verify_hash is None
    assert wire["text"] and wire["text"][0][0] == f"+{STAFF_PHONE}"
    assert shop.producer.name in wire["text"][0][1]
    # MEH-4467: the person is told what is kept about them.
    assert wire["text"][0][1].endswith(PRIVACY_PHONE)


@pytest.mark.parametrize(
    "sender,code_of",
    [
        ("972501112222", lambda c: c),  # right code, another phone
        (STAFF_PHONE, lambda c: f"{(int(c) + 1) % 10**6:06d}"),  # wrong code
    ],
)
@pytest.mark.usefixtures("webhook_settings")
def test_another_number_or_a_wrong_code_confirms_nothing(
    client, db, wire, sender, code_of
):
    shop = Shop(db)
    body = add_whatsapp(client, shop)
    inbound(client, sender, code_of(body["verify_code"]))
    assert fresh(db, body["destination"]["id"]).verified_at is None
    assert wire["text"] == []


def test_an_expired_code_confirms_nothing(client, db, wire, webhook_settings):
    shop = Shop(db)
    body = add_whatsapp(client, shop)
    dest = fresh(db, body["destination"]["id"])
    dest.verify_expires_at = utc_now() - timedelta(minutes=1)
    db.commit()
    inbound(client, STAFF_PHONE, body["verify_code"])
    assert fresh(db, body["destination"]["id"]).verified_at is None


def test_a_new_code_kills_the_old_one(
    client, db, wire, webhook_settings, monkeypatch
):
    codes = iter(["111111", "222222"])
    monkeypatch.setattr(verify.one_time_secret, "new_otp_code", lambda: next(codes))
    shop = Shop(db)
    first = add_whatsapp(client, shop)
    dest_id = first["destination"]["id"]
    second = client.post(f"{URL}/{dest_id}/send-code", headers=shop.headers)
    assert second.status_code == 200, second.text
    inbound(client, STAFF_PHONE, "111111")
    assert fresh(db, dest_id).verified_at is None
    inbound(client, STAFF_PHONE, "222222")
    assert fresh(db, dest_id).verified_at is not None


# --- email ---------------------------------------------------------------------


def test_the_email_link_confirms_once(client, db, wire):
    shop = Shop(db)
    res = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["email_sent"] is True and body["verify_code"] is None
    assert wire["mail"][0][0] == DESK_MAIL
    assert wire["mail"][0][2].endswith(PRIVACY)  # MEH-4467
    token = token_from(wire["mail"])
    ok = client.post(verify.VERIFY_PATH, json={"token": token})
    assert ok.status_code == 200, ok.text
    assert fresh(db, body["destination"]["id"]).verified_at is not None
    again = client.post(verify.VERIFY_PATH, json={"token": token})
    assert again.status_code == 400


def test_a_bad_or_expired_email_token_is_refused(client, db, wire):
    shop = Shop(db)
    body = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    ).json()
    bad = client.post(verify.VERIFY_PATH, json={"token": "not-a-token"})
    assert bad.status_code == 400
    assert bad.json()["detail"]["code"] == "unsubscribe_link_invalid"
    dest = fresh(db, body["destination"]["id"])
    dest.verify_expires_at = utc_now() - timedelta(minutes=1)
    db.commit()
    late = client.post(verify.VERIFY_PATH, json={"token": token_from(wire["mail"])})
    assert late.status_code == 400
    assert fresh(db, body["destination"]["id"]).verified_at is None


def test_a_resend_inside_the_cooldown_sends_no_second_email(client, db, wire):
    shop = Shop(db)
    body = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    ).json()
    again = client.post(
        f"{URL}/{body['destination']['id']}/send-code", headers=shop.headers
    )
    assert again.status_code == 200
    assert again.json()["email_sent"] is False
    assert len(wire["mail"]) == 1


# --- access --------------------------------------------------------------------


def test_an_owner_reaches_only_their_own_destinations(client, db, wire):
    mine, theirs = Shop(db), Shop(db)
    their_dest = add_whatsapp(client, theirs)["destination"]["id"]
    assert [d["id"] for d in client.get(URL, headers=mine.headers).json()] == []
    for method, tail in (("post", "/send-code"), ("delete", "")):
        res = getattr(client, method)(f"{URL}/{their_dest}{tail}", headers=mine.headers)
        assert res.status_code == 404, (method, res.text)
    assert fresh(db, their_dest).removed_at is None


def test_a_confirmed_destination_gets_no_new_code(client, db, wire, webhook_settings):
    shop = Shop(db)
    body = add_whatsapp(client, shop)
    inbound(client, STAFF_PHONE, body["verify_code"])
    res = client.post(
        f"{URL}/{body['destination']['id']}/send-code", headers=shop.headers
    )
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_destination_already_verified"


def test_an_owner_removes_a_destination(client, db, wire):
    shop = Shop(db)
    dest_id = add_whatsapp(client, shop)["destination"]["id"]
    assert client.delete(f"{URL}/{dest_id}", headers=shop.headers).status_code == 204
    assert client.get(URL, headers=shop.headers).json() == []


def test_a_non_owner_cannot_use_the_routes(client, db, wire):
    buyer = auth_header(
        make_user(db, role="consumer", email=f"c{uuid.uuid4().hex[:6]}@example.com")
    )
    assert client.get(URL, headers=buyer).status_code == 403
    res = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=buyer
    )
    assert res.status_code == 403


# --- review follow-ups (rule 5a) ------------------------------------------------


@pytest.mark.usefixtures("webhook_settings")
def test_a_redelivered_message_is_not_matched_twice(client, db, wire, monkeypatch):
    calls = []
    monkeypatch.setattr(
        verify, "match_inbound", lambda db, phone, body: calls.append(phone)
    )
    payload = hook._build_text_payload(
        message_id="wamid.same", from_phone="0529876543", body="123456"
    )
    raw = json.dumps(payload).encode("utf-8")
    sig = {"X-Hub-Signature-256": hook._sign(raw)}
    for _ in range(2):
        assert client.post("/webhook/whatsapp", content=raw, headers=sig).status_code == 200
    # Once, and in the canonical form the destination address is stored in.
    assert calls == [STAFF_PHONE]


@pytest.mark.usefixtures("webhook_settings")
def test_a_failing_match_still_answers_meta_200(client, db, wire, monkeypatch):
    def boom(*a):
        raise RuntimeError("db down")

    monkeypatch.setattr(verify, "match_inbound", boom)
    inbound(client, STAFF_PHONE, "123456")


def test_after_the_cooldown_a_new_email_kills_the_old_link(client, db, wire):
    shop = Shop(db)
    body = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    ).json()
    old = token_from(wire["mail"])
    dest = fresh(db, body["destination"]["id"])
    dest.verify_expires_at = utc_now() + verify.EMAIL_TTL - verify.EMAIL_COOLDOWN
    db.commit()
    again = client.post(
        f"{URL}/{body['destination']['id']}/send-code", headers=shop.headers
    )
    assert again.json()["email_sent"] is True and len(wire["mail"]) == 2
    assert client.post(verify.VERIFY_PATH, json={"token": old}).status_code == 400
    new = token_from(wire["mail"])
    assert client.post(verify.VERIFY_PATH, json={"token": new}).status_code == 200


def test_a_failed_email_send_says_so_and_starts_no_cooldown(client, db, wire):
    shop = Shop(db)
    wire["mail_outcome"] = "failed"
    body = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    ).json()
    assert body["email_sent"] is False
    assert fresh(db, body["destination"]["id"]).verify_expires_at is None
    wire["mail_outcome"] = "sent"
    again = client.post(
        f"{URL}/{body['destination']['id']}/send-code", headers=shop.headers
    )
    assert again.json()["email_sent"] is True and len(wire["mail"]) == 2


def test_adds_and_resends_are_capped_per_business(client, db, wire):
    shop = Shop(db)
    first = add_whatsapp(client, shop)["destination"]["id"]
    for _ in range(9):
        res = client.post(f"{URL}/{first}/send-code", headers=shop.headers)
        assert res.status_code == 200, res.text
    # The 11th call of the day for this business: add or resend alike.
    res = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    )
    assert res.status_code == 429
    assert len(wire["mail"]) == 0


def test_an_owner_with_an_unverified_email_cannot_add(client, db, wire):
    shop = Shop(db)
    shop.owner.email_verified = False
    db.commit()
    res = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    )
    assert res.status_code == 403
    assert wire["mail"] == []


def test_an_owner_cannot_use_another_business_pickup_point(client, db, wire):
    from app.models import ProducerLocation

    mine, theirs = Shop(db), Shop(db)
    point = ProducerLocation(producer_id=theirs.producer.id, kind="pickup", city="חיפה")
    db.add(point)
    db.commit()
    res = client.post(
        URL,
        json={
            "channel": "email",
            "address": DESK_MAIL,
            "pickup_location_id": str(point.id),
        },
        headers=mine.headers,
    )
    assert res.status_code == 404
    assert db.query(ProducerOrderDestination).count() == 0
