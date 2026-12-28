"""MEH-3839 — Resend delivery events: the webhook, the stored row, the tag.

What a business owner loses when her address bounces is an order she never
hears about. These tests hold the three pieces that make that visible:
every email carries a `kind` tag, Resend's signed webhook is the only way a
row gets in, and the row keeps no full address.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import uuid
from datetime import timedelta

import pytest

import app.services.email as email_module
from app.config import settings
from app.models.email_events import EMAIL_EVENT_TYPES, EmailEvent
from app.services import retention_purge
from app.utils.clock import utc_now
from conftest import make_user

SECRET_BYTES = b"meh-3839-test-signing-secret-32b"
SECRET = "whsec_" + base64.b64encode(SECRET_BYTES).decode()
PATH = "/webhook/resend"


@pytest.fixture
def secret(monkeypatch):
    monkeypatch.setattr(settings, "resend_webhook_secret", SECRET)
    return SECRET


def _event(event_type="email.bounced", to="owner@farm.example.co.il", **data):
    payload = {
        "type": event_type,
        "created_at": "2026-11-24T10:00:00.000Z",
        "data": {
            "created_at": "2026-11-24T09:59:00.000Z",
            "email_id": "4ef9a417-02e9-4d39-ad75-9611e0fcc33c",
            "from": "noreply@mehamakor.co.il",
            "to": [to],
            "subject": "הזמנה חדשה מחכה לאישור",
            "tags": {"kind": "order_new_order"},
            **data,
        },
    }
    return json.dumps(payload, ensure_ascii=False)


def _headers(body: str, *, msg_id=None, ts=None, key=SECRET_BYTES):
    msg_id = msg_id or f"msg_{uuid.uuid4().hex}"
    ts = str(int(time.time()) if ts is None else ts)
    signed = f"{msg_id}.{ts}.{body}".encode()
    sig = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    return {
        "svix-id": msg_id,
        "svix-timestamp": ts,
        "svix-signature": f"v1,{sig}",
        "content-type": "application/json",
    }


def _post(client, body, **kw):
    return client.post(PATH, content=body.encode(), headers=_headers(body, **kw))


def _rows(db):
    db.expire_all()
    return db.query(EmailEvent).all()


# --- the webhook -------------------------------------------------------------


def test_a_signed_bounce_is_stored_against_the_owner(client, db, secret):
    owner = make_user(db, email="Owner@Farm.example.co.il", role="producer")
    body = _event(bounce={"type": "Permanent", "subType": "General", "message": "x"})

    r = _post(client, body)

    assert r.status_code == 200
    [row] = _rows(db)
    assert row.event_type == "email.bounced"
    assert row.kind == "order_new_order"
    assert row.user_id == owner.id  # matched case-insensitively
    assert row.recipient_domain == "farm.example.co.il"
    assert row.detail == "Permanent/General"
    assert row.resend_email_id == "4ef9a417-02e9-4d39-ad75-9611e0fcc33c"


def test_the_row_keeps_no_full_address(client, db, secret):
    _post(client, _event("email.complained"))
    [row] = _rows(db)
    stored = [str(getattr(row, c.name)) for c in EmailEvent.__table__.columns]
    assert not any("@" in v for v in stored)


def test_a_wrong_signature_is_refused_and_stores_nothing(client, db, secret):
    body = _event()
    r = client.post(
        PATH, content=body.encode(), headers=_headers(body, key=b"not-the-secret")
    )
    assert r.status_code == 401
    assert _rows(db) == []


def test_a_replayed_old_delivery_is_refused(client, db, secret):
    r = _post(client, _event(), ts=int(time.time()) - 3600)
    assert r.status_code == 401
    assert _rows(db) == []


def test_tags_in_the_list_form_we_send_are_read_too(client, db, secret):
    body = _event("email.clicked", tags=[{"name": "kind", "value": "weekly_summary"}])
    assert _post(client, body).status_code == 200
    [row] = _rows(db)
    assert row.kind == "weekly_summary"


def test_a_signed_event_with_odd_shapes_is_kept_not_a_500(client, db, secret):
    body = _event("email.bounced", tags="x", bounce="Permanent", to=None)
    body = body.replace('"to": [null]', '"to": "nobody"')
    assert _post(client, body).status_code == 200
    [row] = _rows(db)
    assert (row.kind, row.detail, row.recipient_domain) == ("other", None, None)


def test_a_signed_body_that_is_not_an_object_is_acknowledged(client, db, secret):
    assert _post(client, "[1, 2]").status_code == 200
    assert _rows(db) == []


def test_a_display_name_recipient_stores_only_the_domain(client, db, secret):
    _post(client, _event("email.delivered", to="Dana <dana@shop.example.co.il>"))
    [row] = _rows(db)
    assert row.recipient_domain == "shop.example.co.il"


def test_two_accounts_differing_only_in_case_do_not_break_the_hook(client, db, secret):
    from sqlalchemy import text

    make_user(db, email="twin@farm.example.co.il")
    # Refs MEH-4259: new addresses are stored lowercased, so the old pair can
    # only be written raw.
    old = make_user(db, email="twin-old@farm.example.co.il")
    db.execute(
        text("UPDATE users SET email = 'TWIN@farm.example.co.il' WHERE id = :i"),
        {"i": old.id},
    )
    db.commit()
    r = _post(client, _event("email.delivered", to="twin@farm.example.co.il"))
    assert r.status_code == 200
    [row] = _rows(db)
    assert row.user_id is not None


def test_the_same_delivery_twice_is_stored_once(client, db, secret):
    body = _event("email.delivered")
    headers = _headers(body)
    first = client.post(PATH, content=body.encode(), headers=headers)
    second = client.post(PATH, content=body.encode(), headers=headers)
    assert (first.status_code, second.status_code) == (200, 200)
    assert len(_rows(db)) == 1


def test_without_a_secret_the_webhook_is_off(client, db, monkeypatch):
    monkeypatch.setattr(settings, "resend_webhook_secret", "")
    r = _post(client, _event())
    assert r.status_code == 503
    assert _rows(db) == []


@pytest.mark.parametrize(
    "event_type", ["email.sent", "email.opened", "contact.created"]
)
def test_events_we_do_not_count_are_acknowledged_not_stored(
    client, db, secret, event_type
):
    r = _post(client, _event(event_type))
    assert r.status_code == 200
    assert _rows(db) == []


def test_every_stored_type_is_one_resend_sends():
    # The allow-list is ours; a typo in it would silently drop a whole type.
    from resend.webhooks._webhook import WebhookEvent  # noqa: PLC0415
    from typing import get_args  # noqa: PLC0415

    assert set(EMAIL_EVENT_TYPES) <= set(get_args(WebhookEvent))


def test_an_untagged_email_is_stored_as_other(client, db, secret):
    payload = json.loads(_event("email.clicked", click={"link": "https://x"}))
    del payload["data"]["tags"]
    _post(client, json.dumps(payload))
    [row] = _rows(db)
    assert row.kind == "other"
    assert row.user_id is None  # no such user


# --- the tag on the way out --------------------------------------------------


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    monkeypatch.setattr(email_module, "_route_outside_production", lambda *a: a)

    class _Emails:
        @staticmethod
        def send(params):
            calls.append(params)
            return {"id": "x"}

    class _Resend:
        Emails = _Emails

    monkeypatch.setattr(email_module, "configure_resend", lambda key: _Resend)
    return calls


def test_send_email_tags_the_kind(sent):
    email_module.send_email("a@farm.co.il", "s", "b", kind="weekly_summary")
    assert sent[0]["tags"] == [{"name": "kind", "value": "weekly_summary"}]


@pytest.mark.parametrize("bad", ["", "Weekly Summary", "שבועי", "x" * 41])
def test_a_kind_resend_would_reject_goes_out_as_other(sent, bad):
    email_module.send_email("a@farm.co.il", "s", "b", kind=bad)
    assert sent[0]["tags"] == [{"name": "kind", "value": "other"}]


def test_a_caller_without_a_kind_is_tagged_other(sent):
    email_module.send_email("a@farm.co.il", "s", "b")
    assert sent[0]["tags"] == [{"name": "kind", "value": "other"}]


# --- retention ----------------------------------------------------------------


def test_the_purge_drops_events_older_than_30_days(db):
    old = EmailEvent(
        svix_id="msg_old",
        event_type="email.delivered",
        kind="other",
        recipient_domain="x.co.il",
        created_at=utc_now() - timedelta(days=31),
    )
    fresh = EmailEvent(
        svix_id="msg_fresh",
        event_type="email.delivered",
        kind="other",
        recipient_domain="x.co.il",
        created_at=utc_now() - timedelta(days=29),
    )
    db.add_all([old, fresh])
    db.commit()

    retention_purge.run_purge(db)

    assert [r.svix_id for r in _rows(db)] == ["msg_fresh"]


# --- MEH-4259: a business owner whose email does not arrive reaches the admin --


def _digest_lines(db):
    from app.models.email_outbox import EmailOutbox
    from app.services.admin_digest import DIGEST_KIND

    db.expire_all()
    return [
        r.body
        for r in db.query(EmailOutbox).filter(EmailOutbox.kind == DIGEST_KIND).all()
    ]


@pytest.fixture
def admin_email(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")


def _owner(db, email="owner@farm.example.co.il"):
    from conftest import make_producer

    producer = make_producer(db, name="משק הגבעה")
    owner = make_user(db, email=email, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer


@pytest.mark.parametrize(
    "event_type", ["email.bounced", "email.complained", "email.suppressed"]
)
def test_an_owner_whose_mail_fails_is_a_line_in_the_morning_digest(
    client, db, secret, admin_email, event_type
):
    _owner(db)
    assert _post(client, _event(event_type)).status_code == 200
    lines = _digest_lines(db)
    assert len(lines) == 1, lines
    assert "משק הגבעה" in lines[0]
    assert "@" not in lines[0]  # never the address


def test_a_second_failure_the_same_day_adds_no_second_line(
    client, db, secret, admin_email
):
    _owner(db)
    _post(client, _event("email.bounced"))
    _post(client, _event("email.bounced"))
    assert len(_rows(db)) == 2
    assert len(_digest_lines(db)) == 1


def test_a_failure_to_an_account_with_no_business_adds_no_line(
    client, db, secret, admin_email
):
    make_user(db, email="owner@farm.example.co.il")
    _post(client, _event("email.bounced"))
    assert _rows(db) and _digest_lines(db) == []


def test_a_delivered_email_adds_no_line(client, db, secret, admin_email):
    _owner(db)
    _post(client, _event("email.delivered"))
    assert _digest_lines(db) == []


def test_a_replayed_failure_does_not_reach_the_digest_again(
    client, db, secret, admin_email, monkeypatch
):
    # Counts calls, not lines: the 24 h dedupe would also hide a second line,
    # so only the call count shows that a Svix retry stops before it.
    import app.routers.resend_webhook as hook

    calls = []
    monkeypatch.setattr(hook, "note_failure", lambda db, **kw: calls.append(kw))
    _owner(db)
    body = _event("email.bounced")
    _post(client, body, msg_id="msg_same")
    _post(client, body, msg_id="msg_same")
    assert len(calls) == 1


def test_a_failing_digest_line_still_stores_the_event(
    client, db, secret, admin_email, monkeypatch
):
    import app.services.admin_digest as digest

    def boom(*a, **kw):
        raise RuntimeError("digest down")

    monkeypatch.setattr(digest, "defer_in", boom)
    _owner(db)
    assert _post(client, _event("email.bounced")).status_code == 200
    assert len(_rows(db)) == 1
    assert _digest_lines(db) == []


def test_a_failure_to_a_test_business_adds_no_line(client, db, secret, admin_email):
    producer = _owner(db)
    producer.is_test = True
    db.commit()
    _post(client, _event("email.bounced"))
    assert _rows(db) and _digest_lines(db) == []


def test_a_failure_a_day_later_is_a_new_line(client, db, secret, admin_email):
    from datetime import timedelta

    from app.models.email_outbox import EmailOutbox
    from app.utils.clock import utc_now

    _owner(db)
    _post(client, _event("email.bounced"))
    [first] = _rows(db)
    first.created_at = utc_now() - timedelta(hours=25)
    # MEH-4900: the line she got about it is a day old too.
    db.query(EmailOutbox).update({"created_at": first.created_at})
    db.commit()
    _post(client, _event("email.bounced"))
    assert len(_digest_lines(db)) == 2


def test_two_owners_of_one_business_share_the_one_line(client, db, secret, admin_email):
    producer = _owner(db)
    other = make_user(db, email="partner@farm.example.co.il", role="producer")
    other.producer_id = producer.id
    db.commit()
    _post(client, _event("email.bounced"))
    _post(client, _event("email.bounced", to="partner@farm.example.co.il"))
    assert len(_rows(db)) == 2
    assert len(_digest_lines(db)) == 1
