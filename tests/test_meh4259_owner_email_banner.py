"""Refs MEH-4259 (09/12/2026) — a business owner whose email bounces hears it
herself: GET /users/me/email-status drives a dashboard banner, and the first
failure per business per 24 h sends her one WhatsApp template.

Sapir's choice on 09/12 after «דבש הרמה» showed up in the morning digest.
"""

from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import text

import app.routers.resend_webhook as hook
from app.models.email_events import EmailEvent
from app.services import email_failure_digest
from app.services.email_failure_digest import email_undeliverable
from app.services.whatsapp_template_bodies import META_BODIES
from app.services.whatsapp_template_lint import lint
from app.services.whatsapp_templates import OwnerEmailFailingV1
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user
from test_meh3839_resend_events import _event, _post, admin_email, secret  # noqa: F401

STATUS = "/users/me/email-status"


def _add(db, user, event_type, *, minutes_ago=0):
    db.add(
        EmailEvent(
            svix_id=f"msg_{uuid.uuid4().hex}",
            event_type=event_type,
            kind="order_new_order",
            user_id=user.id,
            created_at=utc_now() - timedelta(minutes=minutes_ago),
        )
    )
    db.commit()


def _old_case(db, user, value):
    """An old row, stored before new addresses were lowercased (letter-case PR):
    make_user lowercases, so the mixed-case address is written directly."""
    db.execute(text("UPDATE users SET email = :e WHERE id = :i"), {"e": value, "i": user.id})
    db.commit()
    db.refresh(user)
    return user


def _owner(db, email="owner@farm.example.co.il", phone="0501234567"):
    producer = make_producer(db, name="משק הגבעה")
    producer.phone = phone
    owner = make_user(db, email=email, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return owner


# --- the derived answer ------------------------------------------------------


def test_no_events_is_deliverable(db):
    assert email_undeliverable(db, make_user(db).id) is False


@pytest.mark.parametrize(
    "event_type", ["email.bounced", "email.complained", "email.suppressed"]
)
def test_a_failure_with_nothing_delivered_after_it_is_undeliverable(db, event_type):
    user = make_user(db)
    _add(db, user, "email.delivered", minutes_ago=60)
    _add(db, user, event_type, minutes_ago=5)
    assert email_undeliverable(db, user.id) is True


def test_a_delivery_after_the_failure_clears_it(db):
    user = make_user(db)
    _add(db, user, "email.bounced", minutes_ago=60)
    _add(db, user, "email.delivered", minutes_ago=5)
    assert email_undeliverable(db, user.id) is False


def test_a_delivery_or_click_alone_is_not_a_failure(db):
    user = make_user(db)
    _add(db, user, "email.clicked", minutes_ago=5)
    _add(db, user, "email.delivery_delayed", minutes_ago=4)
    assert email_undeliverable(db, user.id) is False


def test_a_failure_older_than_the_30_day_window_is_ignored(db):
    user = make_user(db)
    _add(db, user, "email.bounced", minutes_ago=31 * 24 * 60)
    assert email_undeliverable(db, user.id) is False


def test_a_failure_filed_under_her_other_account_on_the_same_address_counts(db):
    owner = make_user(db, email="golan@example.com", role="producer")
    other = _old_case(db, make_user(db, email="golan-other@example.com"), "Golan@example.com")
    _add(db, other, "email.bounced")
    assert email_undeliverable(db, owner.id) is True


# --- the webhook files a shared address under the business account ---------


def test_a_bounce_to_a_shared_address_lands_on_the_business_account(
    client, db, secret, admin_email  # noqa: F811
):
    customer = _old_case(
        db, make_user(db, email="customer@farm.example.co.il"), "Owner@Farm.example.co.il"
    )
    owner = _owner(db, email="owner@farm.example.co.il")
    assert customer.created_at <= owner.created_at  # the old pick could be her
    assert _post(client, _event("email.bounced")).status_code == 200
    db.expire_all()
    [row] = db.query(EmailEvent).all()
    assert row.user_id == owner.id


# --- the endpoint -------------------------------------------------------------


def test_email_status_reports_a_bounce_and_that_she_can_change_it(client, db):
    owner = _owner(db)
    _add(db, owner, "email.bounced")
    r = client.get(STATUS, headers=auth_header(owner))
    assert r.status_code == 200
    assert r.json() == {
        "undeliverable": True,
        "email": "owner@farm.example.co.il",
        "can_change": True,
    }


def test_email_status_is_clear_without_events(client, db):
    owner = _owner(db)
    r = client.get(STATUS, headers=auth_header(owner))
    assert r.json()["undeliverable"] is False


def test_a_google_account_cannot_change_its_address(client, db):
    owner = _owner(db)
    owner.google_id = "google-sub-4259"
    db.commit()
    r = client.get(STATUS, headers=auth_header(owner))
    assert r.json()["can_change"] is False


def test_email_status_needs_a_session(client):
    assert client.get(STATUS).status_code == 401


# --- the WhatsApp message -----------------------------------------------------


@pytest.fixture
def told(monkeypatch):
    calls = []
    monkeypatch.setattr(hook, "tell_owner", lambda owner: calls.append(owner))
    return calls


def test_the_first_failure_tells_the_owner_once(
    client, db, secret, admin_email, told  # noqa: F811
):
    _owner(db)
    _post(client, _event("email.bounced"))
    _post(client, _event("email.bounced"))
    assert [(t.producer_name, t.phone) for t in told] == [("משק הגבעה", "0501234567")]


def test_a_delivered_email_tells_nobody(client, db, secret, admin_email, told):  # noqa: F811
    _owner(db)
    _post(client, _event("email.delivered"))
    assert told == []


def test_a_customer_account_is_not_told(client, db, secret, admin_email, told):  # noqa: F811
    make_user(db, email="owner@farm.example.co.il")
    _post(client, _event("email.bounced"))
    assert told == []


def test_tell_owner_sends_the_template_to_the_business_phone(monkeypatch):
    import app.services.whatsapp as whatsapp

    sent = []
    monkeypatch.setattr(
        "app.services.auth_notifications._producer_wa_preflight",
        lambda name, phone, kind: True,
    )
    monkeypatch.setattr(
        whatsapp, "send_template", lambda to, tpl, **kw: sent.append((to, tpl)) or True
    )
    ok = email_failure_digest.tell_owner(
        email_failure_digest.OwnerToTell(producer_name="משק\nהגבעה", phone="050-1234567")
    )
    assert ok is True
    [(to, tpl)] = sent
    assert to.endswith("501234567")
    assert isinstance(tpl, OwnerEmailFailingV1)
    assert tpl.producer_name == "משק הגבעה"  # flattened: Meta refuses a newline


def test_tell_owner_without_a_phone_sends_nothing(monkeypatch):
    import app.services.whatsapp as whatsapp

    sent = []
    monkeypatch.setattr(whatsapp, "send_template", lambda *a, **kw: sent.append(a))
    ok = email_failure_digest.tell_owner(
        email_failure_digest.OwnerToTell(producer_name="משק הגבעה", phone=None)
    )
    assert ok is False and sent == []


def test_the_template_body_passes_metas_rules():
    assert lint(META_BODIES[OwnerEmailFailingV1.name]) == []
