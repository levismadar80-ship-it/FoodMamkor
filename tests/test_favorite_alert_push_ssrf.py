"""SSRF: the favourite alerts' push endpoint (MEH-4650 follow-up, 17/12/2026).

A customer's PUT /users/me/favorites/{id}/alerts carries a Web Push
subscription, and the server POSTs every alert to its `endpoint`. Before this
fix any https URL was kept, so a request could point the server at a cloud
metadata address or a *.railway.internal service. Now:
  - the input is refused (422) unless the endpoint is a browser push service;
  - the sender skips a stored endpoint that is not one (rows saved before).
"""

import pytest
from conftest import auth_header, make_producer, make_user

from app.config import settings
from app.models import Favorite
from app.services import push

KEYS = {"p256dh": "BOr7Xf0aYQ1j2k3l4m5n6o7p8q9r0s", "auth": "a1b2c3d4e5f6g7h8"}


def _put(client, db, endpoint, email):
    user = make_user(db, email=email)
    producer = make_producer(db, name=f"Farm {email}")
    db.add(Favorite(user_id=user.id, producer_id=producer.id))
    db.commit()
    return client.put(
        f"/users/me/favorites/{producer.id}/alerts",
        json={"push_subscription": {"endpoint": endpoint, "keys": KEYS}},
        headers=auth_header(user),
    )


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://169.254.169.254/latest/meta-data/",
        "https://backend.railway.internal/admin",
        "http://fcm.googleapis.com/fcm/send/x",
        "https://fcm.googleapis.com.evil.example/x",
        "https://user@fcm.googleapis.com/fcm/send/x",
        "https://@fcm.googleapis.com/fcm/send/x",
        "https://fcm.googleapis.com:8443/fcm/send/x",
        # urlsplit reads the host as «169.254.169.254\.push.apple.com»,
        # urllib3 (the sender) as 169.254.169.254: found in review.
        "https://169.254.169.254\\.push.apple.com/x",
        "https://.push.apple.com/x",
        "https://a%2eb.notify.windows.com/x",
    ],
)
def test_a_subscription_to_a_host_that_is_not_a_push_service_is_422(
    client, db, endpoint
):
    r = _put(client, db, endpoint, f"ssrf{abs(hash(endpoint))}@example.com")
    assert r.status_code == 422, r.text
    (error,) = r.json()["detail"]
    assert error["loc"] == ["body", "push_subscription"]
    assert error["type"] == "value_error"
    assert error["msg"] == "אחד הפרטים לא תקין"


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://fcm.googleapis.com/fcm/send/abc:def",
        "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
        "https://web.push.apple.com/QOs1",
        "https://wns2-db5p.notify.windows.com/w/?token=x",
    ],
)
def test_a_real_browser_subscription_is_kept(client, db, endpoint):
    r = _put(client, db, endpoint, f"ok{abs(hash(endpoint))}@example.com")
    assert r.status_code == 200, r.text
    assert r.json()["has_push"] is True


def test_the_sender_skips_a_stored_endpoint_that_is_not_a_push_service(
    monkeypatch,
):
    import pywebpush

    calls: list[dict] = []
    monkeypatch.setattr(settings, "vapid_private_key", "priv")
    monkeypatch.setattr(settings, "vapid_public_key", "pub")
    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.setattr(settings, "railway_environment", "production")
    monkeypatch.setattr(pywebpush, "webpush", lambda **kw: calls.append(kw))

    bad = {"endpoint": "https://169.254.169.254/latest/", "keys": KEYS}
    push.send_push_notification(bad, title="t", body="b")
    assert calls == []

    good = {"endpoint": "https://fcm.googleapis.com/fcm/send/x", "keys": KEYS}
    push.send_push_notification(good, title="t", body="b")
    assert len(calls) == 1
    # A push service host could answer 3xx to an internal address: the
    # sender's session follows no redirect.
    assert calls[0]["requests_session"].max_redirects == 0
