"""MEH-4467 — one optional question at the end of a step: the answer reaches
the admin's morning email, and a reason for leaving carries no name."""

from __future__ import annotations

import json

import pytest

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer, User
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


def _delete(client, user, **extra):
    return client.post(
        "/auth/me/delete",
        json={"password": PASSWORD, **extra},
        headers=auth_header(user),
    )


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


def test_a_web_address_in_an_answer_is_not_a_link(client, db):
    assert (
        _answer(client, _owner(db), "לאישור: https://evil.example/x").status_code == 204
    )
    assert (
        _delete(client, make_user(db), reason="http://evil.example").status_code == 200
    )
    lines = _lines(db)
    assert len(lines) == 2
    assert not [line for line in lines if "://" in line]


def test_an_answer_not_yet_emailed_goes_with_the_shop(client, db):
    user = _owner(db)
    assert _answer(client, user, "לא הבנתי את האזורים").status_code == 204
    admin_digest.defer_shop_answer(db, "shop_opened", "נשאר", shop="חנות אחרת")
    db.commit()
    assert _delete(client, user).status_code == 200
    lines = _lines(db)
    assert len(lines) == 1 and "חנות אחרת" in lines[0]


@pytest.mark.parametrize("reason", ["א" * 900, "שלום \ud800"])
def test_a_reason_that_is_too_long_or_broken_is_cut_and_the_account_goes(
    client, db, reason
):
    user = make_user(db)
    r = client.post(
        "/auth/me/delete",
        content=json.dumps({"password": PASSWORD, "reason": reason}),
        headers={**auth_header(user), "content-type": "application/json"},
    )
    assert r.status_code == 200
    assert len(_lines(db)) == 1


def test_a_failure_to_keep_the_reason_does_not_stop_the_deletion(
    client, db, monkeypatch
):
    def boom(*_args):
        raise RuntimeError("no room")

    monkeypatch.setattr(admin_digest, "defer_in", boom)
    user = make_user(db, email="gone@example.com")
    assert _delete(client, user, reason="סיבה").status_code == 200
    assert db.query(User).filter(User.email == "gone@example.com").first() is None


def test_a_test_account_and_a_test_shop_reach_nobody(client, db):
    owner = _owner(db)
    db.query(Producer).filter(Producer.id == owner.producer_id).update(
        {"is_test": True}
    )
    tester = make_user(db)
    tester.is_test = True
    db.commit()
    assert _answer(client, owner, "בדיקה").status_code == 204
    assert _delete(client, tester, reason="בדיקה").status_code == 200
    assert _lines(db) == []
