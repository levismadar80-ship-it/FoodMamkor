"""MEH-4281 — GET /producers/me/alert-reach: how many customers a new product reaches.

The owner sees this number in the add-product form, so it must equal the
people `fire_alerts` actually sends to. The core test seeds one row of every
kind, runs the real fan-out with the send functions patched, and asserts the
endpoint's number equals the recipients the fan-out reached.
"""

import uuid

from conftest import auth_header, make_producer, make_user, verify_phone

from app.models import AlertLog, FavoriteAlert, User
from app.services.alert_sends import fire_alerts
from app.schemas.schemas import AlertContent

URL = "/producers/me/alert-reach"
PUSH = {
    "endpoint": "https://fcm.googleapis.com/fcm/send/x",
    "keys": {"p256dh": "a", "auth": "b"},
}


def _owner(db, producer):
    user = User(
        email=f"p{uuid.uuid4().hex[:8]}@example.com",
        name="Owner",
        password_hash="hash",
        role="producer",
        is_producer=True,
        producer_id=producer.id,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _customer(db, *, phone=None, verified=False):
    user = make_user(db, email=f"c{uuid.uuid4().hex[:8]}@example.com")
    if phone:
        user.phone = phone
        if verified:
            verify_phone(user)
    db.commit()
    return user


def _alert(db, user, producer, **flags):
    db.add(
        FavoriteAlert(
            user_id=user.id,
            producer_id=producer.id,
            notify_new_product=flags.get("notify_new_product", True),
            whatsapp_opt_in=flags.get("whatsapp_opt_in", False),
            push_subscription=flags.get("push_subscription"),
        )
    )
    db.commit()


def _seed_every_kind(db, producer, other):
    # reached: push only
    _alert(db, _customer(db), producer, push_subscription=PUSH)
    # reached: WhatsApp to a verified phone
    _alert(
        db,
        _customer(db, phone="0501111111", verified=True),
        producer,
        whatsapp_opt_in=True,
    )
    # reached once although both channels are on
    _alert(
        db,
        _customer(db, phone="0502222222", verified=True),
        producer,
        whatsapp_opt_in=True,
        push_subscription=PUSH,
    )
    # NOT reached: WhatsApp opt-in, phone never verified
    _alert(db, _customer(db, phone="0503333333"), producer, whatsapp_opt_in=True)
    # NOT reached: no channel at all
    _alert(db, _customer(db), producer)
    # NOT reached: new-product alerts switched off
    _alert(
        db, _customer(db), producer, notify_new_product=False, push_subscription=PUSH
    )
    # NOT reached: follows another business
    _alert(db, _customer(db), other, push_subscription=PUSH)


def test_reach_equals_the_people_the_send_reaches(client, db, monkeypatch):
    producer = make_producer(db, name="Reach Farm")
    other = make_producer(db, name="Other Farm")
    owner = _owner(db, producer)
    _seed_every_kind(db, producer, other)

    r = client.get(URL, headers=auth_header(owner))
    assert r.status_code == 200, r.text
    reach = r.json()["new_product"]

    # The 24h cap and the city filter are not exercised: the count ignores
    # both by design (the copy says «עד הודעה אחת ביום»).
    sent = {"push": 0, "wa": 0}
    monkeypatch.setattr(
        "app.services.push.send_push_notification",
        lambda sub, **k: sent.__setitem__("push", sent["push"] + 1) or "sent",
    )
    monkeypatch.setattr(
        "app.services.alert_sends._send_whatsapp_alert",
        lambda phone, *a, **k: sent.__setitem__("wa", sent["wa"] + 1) or True,
    )
    fire_alerts(
        db, producer.id, "new_product", AlertContent(title="t", body="b", url="/x")
    )
    recipients = {row.user_id for row in db.query(AlertLog).all()}

    assert reach == 3
    assert reach == len(recipients)
    # One message each: the person who switched both on gets WhatsApp only.
    assert sent == {"push": 1, "wa": 2}


def test_zero_for_a_business_nobody_follows(client, db, monkeypatch):
    # A weekday noon: at night and on Shabbat the answer also holds the hour
    # the alert waits for (tests/test_meh4467_updates_reach.py).
    monkeypatch.setattr("app.services.producer_posts.alert_hold_until", lambda _at: None)
    owner = _owner(db, make_producer(db, name="Quiet Farm"))
    r = client.get(URL, headers=auth_header(owner))
    assert r.status_code == 200
    # new_post_at depends on the hour the test runs, so it is not named here.
    got = {k: v for k, v in r.json().items() if k != "new_post_at"}
    assert got == {
        "new_product": 0,
        "new_post": 0,
        "new_post_now": 0,
        "new_post_waiting": False,
    }


def test_zero_while_the_business_is_not_live(client, db):
    # fire_alerts sends nothing for a pending business (MEH-2513), so the
    # owner must not be promised a reach either.
    producer = make_producer(db, name="Pending Farm", status="pending")
    owner = _owner(db, producer)
    _alert(db, _customer(db), producer, push_subscription=PUSH)
    r = client.get(URL, headers=auth_header(owner))
    assert r.json()["new_product"] == 0


def test_requires_a_business_owner(client, db):
    assert client.get(URL).status_code == 401
    consumer = make_user(db, email="notowner@example.com")
    assert client.get(URL, headers=auth_header(consumer)).status_code == 403
