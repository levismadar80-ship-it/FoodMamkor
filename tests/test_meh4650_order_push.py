"""MEH-4650: a business hears a new order as a Web Push on her own devices.

What is held here, by behaviour:
- the owner (or active order staff) saves, reads and removes a browser's
  subscription; another business cannot remove it (IDOR); a 21st device is a
  409 in Hebrew; a malformed subscription is a 422 next to a valid control;
- a new order pushes once to every live device of that business, with the
  orders URL and no customer phone; a 404/410 from the push service deletes
  that device; a failing push never costs the email or the WhatsApp;
- a sign-out ends the push on that browser, with no session needed;
- a revoked staff member's device hears nothing; a retry pushes no second time.

The network is never called: send_push_notification is replaced, and the
one test of push.py itself replaces pywebpush.webpush.
"""

import hashlib
import json
import uuid
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.config import settings
from app.database import SessionLocal
from app.limits import MAX_PUSH_DEVICES
from app.models.business_push import BusinessPushSubscription
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProductOrderItem
from app.routers.business_push import _save_subscription
from app.schemas.business_push import PushSubscriptionIn
from app.services.order_access import OrderAccess
from app.services import product_order_outbox as outbox
from app.services import push
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_user
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import PHONE_STORED, Shop
from tests.test_meh3296_order_notifications import (
    Wire,
    due_order,
    outcome_of,
    owe_now,
)

flag_on = route.flag_on
URL = "/producers/me/push-subscription"
ORDERS_URL = "/he/producer/dashboard/orders"


def sub_json(n: int | str = 1) -> dict:
    return {
        "endpoint": f"https://fcm.googleapis.com/fcm/send/device-{n}",
        "keys": {"p256dh": "B" + "a" * 86, "auth": "c" * 22},
    }


def add_device(db, shop, user=None, n: int | str = 1):
    sub = sub_json(n)
    row = BusinessPushSubscription(
        producer_id=shop.producer.id,
        user_id=(user or shop.owner).id,
        endpoint=sub["endpoint"],
        subscription=sub,
    )
    db.add(row)
    db.commit()
    return row


def devices(db, producer_id=None):
    db.expire_all()
    q = db.query(BusinessPushSubscription)
    if producer_id is not None:
        q = q.filter_by(producer_id=producer_id)
    return q.all()


def staff_member(db, shop, status="active"):
    user = make_user(db, email=f"s{uuid.uuid4().hex[:8]}@example.com")
    db.add(
        ProducerStaff(
            producer_id=shop.producer.id,
            user_id=user.id,
            invited_email=user.email,
            expires_at=utc_now(),
            status=status,
        )
    )
    db.commit()
    return user


# --- routes --------------------------------------------------------------------


def test_the_owner_saves_reads_and_removes_her_device(client, db, flag_on):
    shop = Shop(db)
    res = client.post(URL, json=sub_json(), headers=shop.headers)
    assert res.status_code == 200, res.text
    assert res.json() == {"subscribed": True}
    [row] = devices(db)
    assert (row.producer_id, row.user_id) == (shop.producer.id, shop.owner.id)
    assert row.subscription["keys"]["auth"] == "c" * 22

    # Saving the same browser again updates its keys, never a second row.
    again = sub_json() | {"keys": {"p256dh": "B" + "z" * 86, "auth": "d" * 22}}
    assert client.post(URL, json=again, headers=shop.headers).status_code == 200
    [row] = devices(db)
    assert row.subscription["keys"]["auth"] == "d" * 22

    endpoint = sub_json()["endpoint"]
    got = client.get(URL, params={"endpoint": endpoint}, headers=shop.headers)
    assert got.json() == {"subscribed": True}
    assert (
        client.request(
            "DELETE", URL, json={"endpoint": endpoint}, headers=shop.headers
        ).status_code
        == 204
    )
    assert devices(db) == []
    got = client.get(URL, params={"endpoint": endpoint}, headers=shop.headers)
    assert got.json() == {"subscribed": False}


def test_device_status_fingerprint_stays_scoped_and_cacheless(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    add_device(db, shop)
    endpoint = sub_json()["endpoint"]
    fingerprint = "sha256:" + hashlib.sha256(endpoint.encode("utf-8")).hexdigest()
    got = client.get(URL, params={"endpoint": fingerprint}, headers=shop.headers)
    assert got.json() == {"subscribed": True}
    assert got.headers["cache-control"] == "no-store"
    assert client.get(
        URL, params={"endpoint": fingerprint}, headers=other.headers
    ).json() == {"subscribed": False}
    assert client.get(
        URL, params={"endpoint": "sha256:not-a-digest"}, headers=shop.headers
    ).json() == {"subscribed": False}


@pytest.mark.parametrize("inactive", ["revoked", "blocked"])
def test_device_status_reflects_eligibility_and_can_reassign(
    client, db, flag_on, inactive
):
    shop = Shop(db)
    staff = staff_member(db, shop)
    saved = add_device(db, shop, staff)
    device_id = saved.id
    endpoint = sub_json()["endpoint"]
    fingerprint = "sha256:" + hashlib.sha256(endpoint.encode("utf-8")).hexdigest()

    def read_status(value):
        res = client.get(URL, params={"endpoint": value}, headers=shop.headers)
        assert res.status_code == 200
        assert res.headers["cache-control"] == "no-store"
        return res.json()

    # Same browser, different account in the same business: if the saved
    # user still qualifies, the device really is on and stays on.
    assert read_status(fingerprint) == {"subscribed": True}
    if inactive == "revoked":
        membership = db.query(ProducerStaff).filter_by(user_id=staff.id).one()
        membership.status = "revoked"
    else:
        staff.is_blocked = True
    db.commit()

    assert read_status(fingerprint) == {"subscribed": False}
    assert read_status(endpoint) == {"subscribed": False}
    # Status is read-only. A deliberate new opt-in reassigns the existing
    # device to the current owner, not a second row.
    [existing] = devices(db, shop.producer.id)
    assert (existing.id, existing.user_id) == (device_id, staff.id)
    assert client.post(URL, json=sub_json(), headers=shop.headers).status_code == 200
    [reassigned] = devices(db, shop.producer.id)
    assert (reassigned.id, reassigned.user_id) == (device_id, shop.owner.id)
    assert read_status(fingerprint) == {"subscribed": True}


def test_an_owner_can_remove_an_ineligible_saved_device(client, db, flag_on):
    shop = Shop(db)
    add_device(db, shop, staff_member(db, shop, status="revoked"))
    response = client.request(
        "DELETE", URL, json={"endpoint": sub_json()["endpoint"]}, headers=shop.headers
    )
    assert response.status_code == 204
    assert devices(db, shop.producer.id) == []


def test_distinct_saves_cannot_race_past_the_device_cap(db):
    shop = Shop(db)
    for n in range(MAX_PUSH_DEVICES - 1):
        add_device(db, shop, n=n)
    business_id, owner = shop.producer.id, shop.owner
    access = OrderAccess(producer_id=business_id, user=owner, is_owner=True)
    first_body = PushSubscriptionIn(**sub_json("first-new"))
    second_body = PushSubscriptionIn(**sub_json("other-new"))

    # Two genuine transactions and distinct endpoints. The uncommitted first
    # save owns the producer lock. A bounded PostgreSQL lock wait distinguishes
    # this from the old count+insert race without threads or sleeps.
    with SessionLocal() as first, SessionLocal() as second:
        _save_subscription(first, access, first_body)
        first.flush()
        second.execute(text("SET LOCAL lock_timeout = '250ms'"))
        with pytest.raises(OperationalError) as locked:
            _save_subscription(second, access, second_body)
        assert (
            getattr(locked.value.orig, "sqlstate", None)
            or getattr(locked.value.orig, "pgcode", None)
        ) == "55P03"
        second.rollback()
        first.commit()

        with pytest.raises(HTTPException) as capped:
            _save_subscription(second, access, second_body)
        assert capped.value.status_code == 409
    assert len(devices(db, business_id)) == MAX_PUSH_DEVICES


def test_active_order_staff_may_subscribe_and_a_consumer_may_not(client, db, flag_on):
    shop = Shop(db)
    member = staff_member(db, shop)
    res = client.post(URL, json=sub_json(), headers=auth_header(member))
    assert res.status_code == 200, res.text
    assert [d.user_id for d in devices(db, shop.producer.id)] == [member.id]

    stranger = make_user(db, email=f"c{uuid.uuid4().hex[:8]}@example.com")
    res = client.post(URL, json=sub_json(2), headers=auth_header(stranger))
    assert res.status_code == 403
    assert len(devices(db)) == 1


def test_another_business_cannot_remove_or_read_a_device(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    add_device(db, shop)
    endpoint = sub_json()["endpoint"]
    res = client.request(
        "DELETE", URL, json={"endpoint": endpoint}, headers=other.headers
    )
    assert res.status_code == 204
    assert len(devices(db, shop.producer.id)) == 1  # still hers
    got = client.get(URL, params={"endpoint": endpoint}, headers=other.headers)
    assert got.json() == {"subscribed": False}


def test_signing_out_ends_only_that_browser_and_needs_no_session(client, db, flag_on):
    """27/12: her access token has often expired by the time she signs out, so
    the browser's own secret address is the proof."""
    shop = Shop(db)
    gone, kept = add_device(db, shop, n=1), add_device(db, shop, n=2)
    body = {"endpoint": gone.endpoint, "account_id": str(shop.owner.id)}
    kept_endpoint = kept.endpoint
    first = client.post(f"{URL}/sign-out", json=body)
    assert (first.status_code, first.json()) == (200, {"subscribed": True})
    assert first.headers["cache-control"] == "no-store"
    assert [d.endpoint for d in devices(db)] == [kept_endpoint]
    # It was not on here (any more): the browser keeps no note to restore it.
    again = client.post(f"{URL}/sign-out", json=body)
    assert (again.status_code, again.json()) == (200, {"subscribed": False})
    bad = client.post(f"{URL}/sign-out", json={"endpoint": "https://example.com/x"})
    assert bad.status_code == 422


@pytest.mark.parametrize("known", [True, False])
def test_someone_else_signing_out_ends_it_but_is_not_offered_it(client, db, flag_on, known):
    """The owner's session ran out, and the next person at the device signs
    out: the push ends, and is never offered back to that person."""
    shop = Shop(db)
    body = {"endpoint": add_device(db, shop).endpoint}
    if known:
        body["account_id"] = str(uuid.uuid4())
    got = client.post(f"{URL}/sign-out", json=body)
    assert got.json() == {"subscribed": False}
    assert devices(db) == []


def test_the_device_cap_is_a_409_in_hebrew(client, db, flag_on):
    shop = Shop(db)
    for n in range(MAX_PUSH_DEVICES):
        add_device(db, shop, n=n)
    res = client.post(URL, json=sub_json("new"), headers=shop.headers)
    assert res.status_code == 409
    assert "מכשירים" in res.json()["detail"]
    # A device she already has is an update, not a new row: allowed at the cap.
    assert client.post(URL, json=sub_json(0), headers=shop.headers).status_code == 200
    assert len(devices(db)) == MAX_PUSH_DEVICES


@pytest.mark.parametrize(
    "bad",
    [
        {"endpoint": "http://fcm.googleapis.com/x"},  # not https
        {"keys": {"p256dh": "B" + "a" * 86}},  # no auth key
        {"endpoint": "https://fcm.googleapis.com/" + "x" * 2100},  # too long
        {"keys": {"p256dh": "a b", "auth": "c" * 22}},  # not base64url
        # MEH-4650 SSRF: the server POSTs to the endpoint, so only the
        # browsers' push services are accepted, never an internal host.
        {"endpoint": "https://169.254.169.254/latest/meta-data"},
        {"endpoint": "https://backend.railway.internal/x"},
        {"endpoint": "https://fcm.googleapis.com.evil.example/x"},
        {"endpoint": "https://user@fcm.googleapis.com/x"},
    ],
)
def test_a_malformed_subscription_is_a_422(client, db, flag_on, bad):
    shop = Shop(db)
    good = client.post(URL, json=sub_json("ok"), headers=shop.headers)
    assert good.status_code == 200  # the control: the same shape, valid
    res = client.post(URL, json=sub_json("ok") | bad, headers=shop.headers)
    assert res.status_code == 422
    assert len(devices(db)) == 1


def test_empty_userinfo_gets_approved_endpoint_error(client, db, flag_on):
    shop = Shop(db)
    payload = sub_json("ok") | {
        "endpoint": "https://@fcm.googleapis.com/fcm/send/example"
    }
    res = client.post(URL, json=payload, headers=shop.headers)
    assert res.status_code == 422
    (error,) = res.json()["detail"]
    assert error["loc"] == ["body", "endpoint"]
    assert error["type"] == "value_error"
    assert error["msg"] == "אחד הפרטים לא תקין"
    assert not devices(db)


# --- sending -------------------------------------------------------------------


def order_of_two_challot(db, shop):
    order = due_order(db, shop)
    db.add(
        ProductOrderItem(
            order_id=order.id,
            product_id=shop.bread.id,
            name=shop.bread.name,
            unit_price_agorot=2800,
            price_unit="unit",
            qty=2,
        )
    )
    db.commit()
    return order


@pytest.fixture
def pushes(monkeypatch):
    calls: list[tuple[dict, dict]] = []
    result = {"value": push.PUSH_SENT}

    def fake(subscription, **kw):
        calls.append((subscription, kw))
        value = result["value"]
        if isinstance(value, Exception):
            raise value
        return value(subscription) if callable(value) else value

    monkeypatch.setattr("app.services.push.send_push_notification", fake)
    calls_result = calls, result
    return calls_result


def test_a_new_order_pushes_to_every_device_of_the_business(db, monkeypatch, pushes):
    calls, _ = pushes
    wire = Wire(monkeypatch)
    shop = Shop(db)
    other = Shop(db)
    add_device(db, shop, n=1)
    add_device(db, shop, staff_member(db, shop), n=2)
    add_device(db, other, n=3)  # another business's device hears nothing
    row = owe_now(db, order_of_two_challot(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    assert sorted(c[0]["endpoint"] for c in calls) == [
        sub_json(1)["endpoint"],
        sub_json(2)["endpoint"],
    ]
    for _sub, kw in calls:
        assert kw["title"] == "הזמנה חדשה"
        assert kw["url"] == ORDERS_URL
        assert kw["body"] == "דנה · 2 פריטים"
        assert PHONE_STORED[-7:] not in kw["body"]
    assert outcome_of(db, row)[0] == "sent"
    assert len(wire.mail) == 1


def test_the_whatsapp_row_and_a_retry_push_nothing(db, monkeypatch, pushes):
    calls, _ = pushes
    Wire(monkeypatch)
    shop = Shop(db)
    add_device(db, shop)
    order = due_order(db, shop)
    owe_now(db, order, "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert calls == []
    other = due_order(db, shop)
    retry = owe_now(db, other, "new_order", "email")
    retry.attempts = 1
    db.commit()
    outbox.dispatch_due(db)
    assert calls == []


def test_a_gone_device_is_deleted_and_the_live_one_kept(db, monkeypatch, pushes):
    calls, result = pushes
    Wire(monkeypatch)
    shop = Shop(db)
    add_device(db, shop, n="gone")
    add_device(db, shop, n="live")
    result["value"] = lambda sub: (
        push.PUSH_GONE if sub["endpoint"].endswith("gone") else push.PUSH_SENT
    )
    owe_now(db, due_order(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    assert len(calls) == 2
    assert [d.endpoint for d in devices(db)] == [sub_json("live")["endpoint"]]


def test_a_failing_push_never_costs_the_email_or_the_whatsapp(db, monkeypatch, pushes):
    _calls, result = pushes
    result["value"] = RuntimeError("push service down")
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    db.commit()
    add_device(db, shop)
    order = due_order(db, shop)
    mail = owe_now(db, order, "new_order", "email")
    wa = owe_now(db, order, "new_order", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, mail)[0] == "sent"
    assert outcome_of(db, wa)[0] == "sent"
    assert len(wire.mail) == 1 and len(wire.wa) == 1
    assert len(devices(db)) == 1  # a failure is not a dead device


def test_a_revoked_staff_members_device_hears_nothing(db, monkeypatch, pushes):
    calls, _ = pushes
    Wire(monkeypatch)
    shop = Shop(db)
    add_device(db, shop, staff_member(db, shop, status="revoked"))
    owe_now(db, due_order(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    assert calls == []


def test_push_excludes_recipients_without_current_order_access(db, monkeypatch, pushes):
    calls, _ = pushes
    Wire(monkeypatch)
    orphan = Shop(db)
    add_device(db, orphan, staff_member(db, orphan), n="orphan")
    orphan.owner.producer_id = None
    wrong_role = Shop(db)
    add_device(db, wrong_role, n="wrong-role")
    wrong_role.owner.role = "consumer"
    blocked_shop = Shop(db)
    blocked_staff = staff_member(db, blocked_shop)
    add_device(db, blocked_shop, blocked_staff, n="blocked")
    blocked_staff.is_blocked = True
    db.commit()
    owe_now(db, due_order(db, orphan), "new_order", "email")
    owe_now(db, due_order(db, wrong_role), "new_order", "email")
    owe_now(db, due_order(db, blocked_shop), "new_order", "email")
    outbox.dispatch_due(db)
    assert calls == []


def test_push_rechecks_later_devices_and_keeps_a_device_moved_during_send(
    db, monkeypatch, pushes
):
    calls, result = pushes
    Wire(monkeypatch)
    shop, other = Shop(db), Shop(db)
    first = add_device(db, shop, n="moved-during-send")
    staff = staff_member(db, shop)
    add_device(db, shop, staff, n="revoked-during-send")
    first_id, new_business = first.id, other.producer.id
    new_owner, staff_id = other.owner.id, staff.id

    def move_and_revoke(_subscription):
        with SessionLocal() as other_session:
            saved = other_session.get(BusinessPushSubscription, first_id)
            saved.producer_id = new_business
            saved.user_id = new_owner
            member = (
                other_session.query(ProducerStaff)
                .filter(ProducerStaff.user_id == staff_id)
                .one()
            )
            member.status = "revoked"
            other_session.commit()
        return push.PUSH_GONE

    result["value"] = move_and_revoke
    owe_now(db, due_order(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    assert [call[0]["endpoint"] for call in calls] == [
        sub_json("moved-during-send")["endpoint"],
    ]
    assert [row.id for row in devices(db, new_business)] == [first_id]


# --- push.py: the dead-subscription signal --------------------------------------


class _Resp:
    def __init__(self, status_code):
        self.status_code = status_code
        self.text = ""


@pytest.mark.parametrize(
    ("status", "want"),
    [(410, push.PUSH_GONE), (404, push.PUSH_GONE), (500, push.PUSH_FAILED)],
)
def test_send_push_names_a_dead_subscription(monkeypatch, status, want):
    import pywebpush

    monkeypatch.setattr(settings, "vapid_private_key", "priv")
    monkeypatch.setattr(settings, "vapid_public_key", "pub")
    monkeypatch.setattr("app.services.outbound_guard.push_allowed", lambda: True)

    def boom(**_kw):
        raise pywebpush.WebPushException("x", response=_Resp(status))

    monkeypatch.setattr(pywebpush, "webpush", boom)
    assert push.send_push_notification(sub_json(), title="t", body="b") == want


def test_send_push_reports_sent(monkeypatch):
    import pywebpush

    calls = []
    monkeypatch.setattr(settings, "vapid_private_key", "priv")
    monkeypatch.setattr(settings, "vapid_public_key", "pub")
    monkeypatch.setattr("app.services.outbound_guard.push_allowed", lambda: True)
    monkeypatch.setattr(pywebpush, "webpush", lambda **kw: calls.append(kw))
    assert (
        push.send_push_notification(sub_json(), title="t", body="b") == push.PUSH_SENT
    )
    assert len(calls) == 1


def test_send_failure_does_not_log_endpoint_or_provider_body(monkeypatch, caplog):
    import pywebpush

    private_endpoint = sub_json()["endpoint"]
    private_body = "synthetic provider secret"
    monkeypatch.setattr(settings, "vapid_private_key", "priv")
    monkeypatch.setattr(settings, "vapid_public_key", "pub")
    monkeypatch.setattr("app.services.outbound_guard.push_allowed", lambda: True)

    def raise_with_details(**_kwargs):
        raise RuntimeError(f"{private_endpoint}: {private_body}")

    monkeypatch.setattr(pywebpush, "webpush", raise_with_details)
    assert (
        push.send_push_notification(sub_json(), title="t", body="b") == push.PUSH_FAILED
    )
    assert "push notification failed" in caplog.text
    assert private_endpoint not in caplog.text
    assert private_body not in caplog.text


# --- review follow-ups ----------------------------------------------------------


def test_a_browser_saved_by_another_business_moves_to_it(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    assert client.post(URL, json=sub_json(7), headers=shop.headers).status_code == 200
    assert client.post(URL, json=sub_json(7), headers=other.headers).status_code == 200
    assert devices(db, shop.producer.id) == []
    assert [d.endpoint for d in devices(db, other.producer.id)] == [
        sub_json(7)["endpoint"]
    ]


def test_an_observant_business_hears_no_push_during_shabbat(db, monkeypatch, pushes):
    calls, _ = pushes
    Wire(monkeypatch)
    shop = Shop(db, shabbat_observant=True)
    add_device(db, shop)
    row = owe_now(db, due_order(db, shop), "new_order", "email")
    shabbat = datetime(2026, 11, 21, 10)  # Saturday noon, Israel
    row.send_after = shabbat - timedelta(minutes=1)
    db.commit()
    outbox.dispatch_due(db, now=shabbat)
    assert calls == []


def test_a_test_business_and_a_former_owner_hear_nothing(db, monkeypatch, pushes):
    calls, _ = pushes
    Wire(monkeypatch)
    test_shop = Shop(db)
    test_shop.producer.is_test = True
    db.commit()
    add_device(db, test_shop, n="test")
    owe_now(db, due_order(db, test_shop), "new_order", "email")

    left = Shop(db)
    add_device(db, left, n="left")
    left.owner.producer_id = None  # she no longer owns the business
    db.commit()
    owe_now(db, due_order(db, left), "new_order", "email")
    outbox.dispatch_due(db)
    assert calls == []


def test_an_orders_pushes_stop_when_the_time_budget_is_spent(db, monkeypatch, pushes):
    from app.services import business_push

    calls, _ = pushes
    Wire(monkeypatch)
    shop = Shop(db)
    for n in range(3):
        add_device(db, shop, n=n)
    clock = iter([0.0, 0.0, business_push.PUSH_BUDGET_SECONDS, 99.0, 99.0])
    monkeypatch.setattr(business_push.time, "monotonic", lambda: next(clock))
    row = owe_now(db, due_order(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    assert len(calls) == 1
    assert outcome_of(db, row)[0] == "sent"  # the email still goes


def test_send_push_refuses_a_host_that_is_not_a_push_service(monkeypatch):
    import pywebpush

    calls = []
    monkeypatch.setattr(settings, "vapid_private_key", "priv")
    monkeypatch.setattr(settings, "vapid_public_key", "pub")
    monkeypatch.setattr("app.services.outbound_guard.push_allowed", lambda: True)
    monkeypatch.setattr(pywebpush, "webpush", lambda **kw: calls.append(kw))
    bad = {**sub_json(), "endpoint": "https://169.254.169.254\\.push.apple.com/x"}
    assert push.send_push_notification(bad, title="t", body="b") == push.PUSH_FAILED
    assert calls == []
    assert (
        push.send_push_notification(sub_json(), title="t", body="b") == push.PUSH_SENT
    )
    assert calls[0]["requests_session"].max_redirects == 0


# --- the number on the app icon --------------------------------------------------


def test_the_push_carries_how_many_orders_wait_for_an_answer(db, monkeypatch, pushes):
    calls, _ = pushes
    Wire(monkeypatch)
    shop, other = Shop(db), Shop(db)
    add_device(db, shop)
    due_order(db, shop)  # an older order, still waiting
    answered = due_order(db, shop)
    answered.status = "confirmed"
    due_order(db, other)  # another business's order is not counted
    db.commit()
    owe_now(db, due_order(db, shop), "new_order", "email")
    outbox.dispatch_due(db)
    [(_sub, kw)] = calls
    assert kw["app_badge"] == 2


def test_an_order_confirmed_by_itself_leaves_zero_waiting(db, monkeypatch, pushes):
    calls, _ = pushes
    Wire(monkeypatch)
    shop = Shop(db)
    add_device(db, shop)
    order = due_order(db, shop)
    order.status = "confirmed"
    db.commit()
    owe_now(db, order, "new_order", "email")
    outbox.dispatch_due(db)
    [(_sub, kw)] = calls
    assert kw["app_badge"] == 0


@pytest.mark.parametrize(
    ("options", "expected"),
    [({"app_badge": 3}, 3), ({"app_badge": 0}, 0), ({}, None)],
)
def test_the_payload_names_a_count_only_when_the_sender_gave_one(
    monkeypatch, options, expected
):
    # The favorite alerts share this sender and must not touch the number.
    import pywebpush

    calls: list[dict] = []
    monkeypatch.setattr(settings, "vapid_private_key", "x")
    monkeypatch.setattr(settings, "vapid_public_key", "y")
    monkeypatch.setattr("app.services.outbound_guard.push_allowed", lambda: True)
    monkeypatch.setattr(pywebpush, "webpush", lambda **kw: calls.append(kw))
    outcome = push.send_push_notification(sub_json(), title="t", body="b", **options)
    assert outcome == push.PUSH_SENT
    payload = json.loads(calls[0]["data"])
    assert payload.get("app_badge") == expected
    assert ("app_badge" in payload) is (expected is not None)


# --- «התראת ניסיון» (MEH-4882) ---------------------------------------------------

TEST_URL = f"{URL}/test"


@pytest.fixture
def sent_pushes(monkeypatch):
    from app.rate_limit import limiter

    limiter.reset()
    calls: list[dict] = []
    calls_outcome = {"value": push.PUSH_SENT}

    def fake(subscription, **kwargs):
        calls.append({"endpoint": subscription["endpoint"], **kwargs})
        return calls_outcome["value"]

    monkeypatch.setattr(push, "send_push_notification", fake)
    return calls, calls_outcome


def ask_test(client, shop, n=1):
    body = {"endpoint": sub_json(n)["endpoint"]}
    return client.post(TEST_URL, json=body, headers=shop.headers)


def test_a_trial_push_reaches_only_the_device_that_asked(
    client, db, flag_on, sent_pushes
):
    calls, _ = sent_pushes
    shop = Shop(db)
    add_device(db, shop, n=1)
    add_device(db, shop, n=2)
    assert ask_test(client, shop, 2).status_code == 204
    [call] = calls
    assert call["endpoint"] == sub_json(2)["endpoint"]
    assert call["title"] == "התראת ניסיון"
    assert "זו לא הזמנה אמיתית" in call["body"]
    assert call.get("app_badge") is None, "a trial leaves the icon's number alone"
    assert call["ttl"] <= 60


def test_a_trial_push_to_another_business_or_an_unknown_device_sends_nothing(
    client, db, flag_on, sent_pushes
):
    calls, _ = sent_pushes
    shop, other = Shop(db), Shop(db)
    add_device(db, shop)
    theirs, unknown = ask_test(client, other), ask_test(client, other, 9)
    assert theirs.status_code == unknown.status_code == 502
    assert theirs.json()["detail"] == unknown.json()["detail"]
    assert calls == []


def test_a_gone_device_is_removed_and_a_failed_one_stays(
    client, db, flag_on, sent_pushes
):
    _, outcome = sent_pushes
    shop = Shop(db)
    add_device(db, shop)
    outcome["value"] = push.PUSH_FAILED
    assert ask_test(client, shop).status_code == 502
    assert len(devices(db)) == 1
    outcome["value"] = push.PUSH_GONE
    # Told apart from a passing failure, so the page can drop the dead one.
    assert ask_test(client, shop).status_code == 410
    assert devices(db) == []


def test_trial_pushes_are_limited(client, db, flag_on, sent_pushes):
    calls, _ = sent_pushes
    shop = Shop(db)
    add_device(db, shop)
    codes = [ask_test(client, shop).status_code for _ in range(6)]
    assert codes == [204] * 5 + [429]
    assert len(calls) == 5
