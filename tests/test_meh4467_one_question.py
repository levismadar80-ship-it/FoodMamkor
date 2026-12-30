"""MEH-4467 — one optional question at the end of a step: the answer reaches
the admin's morning email, and a reason for leaving carries no name."""

from __future__ import annotations

import pytest

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import User
from app.services import admin_digest
from tests.conftest import auth_header, make_producer, make_user

# guard-ok: make_user's default test password, not a credential
PASSWORD = "Zx7Yp9Mq2Lr4"


@pytest.fixture(autouse=True)
def _admin_email(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")


def _lines(db) -> list[str]:
    db.expire_all()
    rows = db.query(EmailOutbox).filter(EmailOutbox.kind == admin_digest.DIGEST_KIND)
    return [str(r.body) for r in rows]


def _owner(db):
    producer = make_producer(db, name="מאפיית הבדיקה", status="pending")
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user


def _answer(client, user, text):
    return client.post(
        "/producers/me/answer",
        json={"place": "shop_opened", "text": text},
        headers=auth_header(user),
    )


def test_the_shop_answer_waits_for_the_morning_email_with_its_name(client, db):
    assert _answer(client, _owner(db), "לא הבנתי <b>מה זה</b>\nאזור").status_code == 204
    assert _lines(db) == [
        "פתיחת חנות, מה היה קשה או לא ברור (מאפיית הבדיקה): לא הבנתי מה זה אזור"
    ]


@pytest.mark.parametrize("text,status", [("", 422), ("א" * 501, 422), ("   ", 204)])
def test_an_answer_that_says_nothing_or_too_much_is_not_kept(client, db, text, status):
    assert _answer(client, _owner(db), text).status_code == status
    assert _lines(db) == []


def test_only_a_business_answers_about_its_shop(client, db):
    assert _answer(client, make_user(db), "שלום").status_code == 403
    assert _lines(db) == []


def test_the_reason_for_leaving_is_kept_without_who_left(client, db):
    user = make_user(db, email="leaving@example.com")
    r = client.post(
        "/auth/me/delete",
        json={"password": PASSWORD, "reason": "לא מצאתי משלוח לעיר שלי"},
        headers=auth_header(user),
    )
    assert r.status_code == 200
    assert db.query(User).filter(User.email == "leaving@example.com").first() is None
    assert _lines(db) == ["מחיקת חשבון, למה עזבו: לא מצאתי משלוח לעיר שלי"]


@pytest.mark.parametrize("extra", [{}, {"reason": None}, {"reason": "  "}])
def test_leaving_without_a_reason_works_as_before(client, db, extra):
    user = make_user(db)
    r = client.post(
        "/auth/me/delete",
        json={"password": PASSWORD, **extra},
        headers=auth_header(user),
    )
    assert r.status_code == 200
    assert _lines(db) == []


def test_a_wrong_password_keeps_the_account_and_drops_the_reason(client, db):
    user = make_user(db)
    r = client.post(
        "/auth/me/delete",
        json={"password": "wrong-password-1", "reason": "סיבה"},
        headers=auth_header(user),
    )
    assert r.status_code >= 400
    assert _lines(db) == []
