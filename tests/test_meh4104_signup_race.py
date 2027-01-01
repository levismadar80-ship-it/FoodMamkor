"""MEH-4104: two signups with the same email at the same moment.

Both requests pass the "is this email taken?" lookup before either commits;
the second commit then hits the unique index on users.email. Before the fix
that IntegrityError escaped as a 500, which broke the anti-enumeration
contract (MEH-328: a taken email gets the same 200 ack as a free one). On the
business route the rollback must also drop the already-flushed producer.

The race is reproduced for real, not mocked: a one-shot session hook runs the
route's own email lookup, and right after it returns "free", commits a
competing user with that email through a separate session. The route's commit
then fails on the real unique index, exactly as in production.
"""

import logging

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Producer, User
from app.services.login_session import _REGISTER_ACK_DETAIL
from conftest import valid_producer_register_payload

EMAIL = "race-meh4104@example.com"


@pytest.fixture
def competing_signup():
    """Commit a rival user with EMAIL just after the route's lookup runs."""
    fired = {"done": False}

    def _hook(state):
        if fired["done"] or not state.is_select:
            return None
        sql = str(state.statement)
        if "FROM users" not in sql or "users.email" not in sql:
            return None
        fired["done"] = True
        result = state.invoke_statement()  # the route sees "email is free"
        rival = SessionLocal()
        try:
            rival.add(User(email=EMAIL, name="מתחרה", role="consumer"))
            rival.commit()
        finally:
            rival.close()
        return result

    event.listen(Session, "do_orm_execute", _hook)
    yield fired
    event.remove(Session, "do_orm_execute", _hook)


def _consumer_payload():
    return {
        "email": EMAIL,
        "password": "Str0ng-Passphrase-4104!",
        "name": "נועה בדיקה",
        "terms_accepted": True,
    }


def _producer_payload():
    payload = valid_producer_register_payload()
    payload["email"] = EMAIL
    payload["phone"] = "0521234567"
    payload["terms_accepted"] = True
    return payload


def _assert_lost_race_reply(resp, caplog):
    """Only the new branch logs this, so a false green via the ordinary
    collision branch (rival committed before the lookup) goes red here."""
    assert "signup lost a same-email race" in caplog.text
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"detail": _REGISTER_ACK_DETAIL}
    # MEH-328/MEH-3087: same cookie as every other signup reply.
    assert "__Secure-SignupMarker=" in resp.headers.get("set-cookie", "")


def _users(db):
    db.expire_all()
    return db.query(User).filter(User.email == EMAIL).all()


def test_consumer_signup_that_loses_the_race_gets_the_same_ack(
    client, db, competing_signup, caplog
):
    caplog.set_level(logging.INFO, logger="app.services.signup_race")
    resp = client.post("/auth/register", json=_consumer_payload())
    assert competing_signup["done"], "the race hook never ran: test proves nothing"
    _assert_lost_race_reply(resp, caplog)
    assert [u.name for u in _users(db)] == ["מתחרה"]


def test_business_signup_that_loses_the_race_leaves_no_orphan_business(
    client, db, competing_signup, caplog
):
    caplog.set_level(logging.INFO, logger="app.services.signup_race")
    name = _producer_payload()["producer_name"]
    resp = client.post("/auth/register/producer", json=_producer_payload())
    assert competing_signup["done"], "the race hook never ran: test proves nothing"
    _assert_lost_race_reply(resp, caplog)
    assert [u.name for u in _users(db)] == ["מתחרה"]
    db.expire_all()
    assert db.query(Producer).filter(Producer.name == name).count() == 0


def test_free_email_without_a_race_still_registers(client, db):
    """Control: the same payload with no rival creates the account."""
    resp = client.post("/auth/register", json=_consumer_payload())
    assert resp.status_code == 200, resp.text
    assert [u.name for u in _users(db)] == ["נועה בדיקה"]


def test_an_integrity_error_about_something_else_is_not_swallowed(db, monkeypatch):
    """No row owns the email, so the failure is not the race: re-raise.

    Without this the route would answer "check your inbox" for an account
    that was never created.
    """
    from sqlalchemy.exc import IntegrityError

    from app.services.signup_race import commit_new_signup

    def _boom():
        raise IntegrityError("INSERT", {}, Exception("other constraint"))

    monkeypatch.setattr(db, "commit", _boom)
    with pytest.raises(IntegrityError):
        commit_new_signup(db, EMAIL)
