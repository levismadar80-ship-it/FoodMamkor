"""MEH-3883 audit (comment on the card, 01/12): the MEH-4104 race at the three
OAuth first-login sites — /auth/google, /auth/apple and the business signup's
OAuth step (/auth/register/producer/oauth).

Two requests pass the "is this email taken?" lookup before either commits; the
second commit hits the unique index on users.email (or on google_id / apple_id)
and, before the fix, escaped as a 500. An OAuth answer is a session, so the
lost request now takes the «already registered» branch on the row that won:
- the rival is a password account → the usual 409 (no silent link, MEH-3104);
- the rival is the same Google / Apple identity (a second tab) → signed in.

Reproduced for real, as tests/test_meh4104_signup_race.py: a one-shot session
hook lets the route's EMAIL lookup run, then commits a rival through a separate
session; the route's commit fails on the real unique index.
"""

import logging

import pytest
from joserfc import jwt as jose_jwt
from sqlalchemy import event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import _jwt_key
from app.config import settings
from app.database import SessionLocal
from app.models import User
from app.routers import auth as auth_router
from app.routers import auth_register_producer as reg_router
from app.services import signup_race
from app.api_errors import detail_text

EMAIL = "race-meh3883@example.com"
GOOGLE_SUB = "g-race-3883"
APPLE_SUB = "a-race-3883"
LOST = "oauth first login lost a race"
TAKEN = "מייל זה כבר רשום עם סיסמה. התחברו עם סיסמה במקום."


def _rival_hook(rival_kwargs, extra_rows=()):
    fired = {"done": False}

    def _hook(state):
        if fired["done"] or not state.is_select:
            return None
        # Only the route's lookup BY EMAIL (the provider-id lookup also selects
        # the email column, so the WHERE clause is what tells them apart).
        # The letter-case PR (MEH-4259) made it lower(users.email).
        sql = str(state.statement)
        if "WHERE users.email" not in sql and "WHERE lower(users.email)" not in sql:
            return None
        fired["done"] = True
        result = state.invoke_statement()  # the route sees "email is free"
        rival = SessionLocal()
        try:
            rival.add(User(email=EMAIL, name="מתחרה", role="consumer", **rival_kwargs))
            for row in extra_rows:
                rival.add(User(name="אחרת", role="consumer", **row))
            rival.commit()
        finally:
            rival.close()
        return result

    return fired, _hook


@pytest.fixture
def race():
    hooks = []

    def arm(extra_rows=(), **rival_kwargs):
        fired, hook = _rival_hook(rival_kwargs, extra_rows)
        event.listen(Session, "do_orm_execute", hook)
        hooks.append(hook)
        return fired

    yield arm
    for hook in hooks:
        event.remove(Session, "do_orm_execute", hook)


@pytest.fixture
def providers(monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "dummy-google-id")
    monkeypatch.setattr(settings, "apple_client_id", "dummy-apple-id")
    google = {"sub": GOOGLE_SUB, "email": EMAIL, "name": "נועה"}
    apple = {"sub": APPLE_SUB, "email": EMAIL}
    for mod in (auth_router, reg_router):
        monkeypatch.setattr(mod, "_verify_google_token", lambda token: google)
        monkeypatch.setattr(mod, "_verify_apple_token", lambda token: apple)
        monkeypatch.setattr(mod, "_upload_google_avatar_or_none", lambda url: None)


def _google(client):
    return client.post("/auth/google", json={"id_token": "t", "terms_accepted": True})


def _apple(client):
    return client.post("/auth/apple", json={"id_token": "t", "terms_accepted": True})


def _business(client, provider):
    return client.post(
        "/auth/register/producer/oauth", json={"provider": provider, "id_token": "t"}
    )


def _signed_in_as(response):
    token = jose_jwt.decode(response.json()["access_token"], _jwt_key())
    return token.claims["sub"]


def _users(db):
    db.expire_all()
    return db.query(User).filter(User.email == EMAIL).all()


class TestPasswordAccountWinsTheRace:
    """The rival is a password signup: the OAuth request gets the usual 409."""

    @pytest.mark.parametrize(
        "call",
        [
            _google,
            _apple,
            lambda c: _business(c, "google"),
            lambda c: _business(c, "apple"),
        ],
        ids=["google", "apple", "business-google", "business-apple"],
    )
    def test_lost_race_answers_409_not_500(
        self, client, db, race, providers, caplog, call
    ):
        fired = race(password_hash="$2b$12$placeholder")
        with caplog.at_level(logging.INFO):
            r = call(client)
        assert fired["done"], (
            "control: the rival was committed between lookup and insert"
        )
        assert LOST in caplog.text, "the new branch ran (not the ordinary collision)"
        assert r.status_code == 409, r.text
        assert detail_text(r.json()["detail"]) == TAKEN
        users = _users(db)
        assert (
            len(users) == 1 and users[0].google_id is None and users[0].apple_id is None
        )


class TestSameIdentityWinsTheRace:
    """The rival is this same Google / Apple login in another tab: signed in."""

    def test_google_second_tab_signs_in_as_the_winner(
        self, client, db, race, providers, caplog
    ):
        fired = race(google_id=GOOGLE_SUB, email_verified=True)
        with caplog.at_level(logging.INFO):
            r = _google(client)
        assert fired["done"] and LOST in caplog.text
        assert r.status_code == 200, r.text
        users = _users(db)
        assert len(users) == 1
        assert _signed_in_as(r) == str(users[0].id)

    def test_apple_second_tab_signs_in_as_the_winner(
        self, client, db, race, providers, caplog
    ):
        fired = race(apple_id=APPLE_SUB, email_verified=True)
        with caplog.at_level(logging.INFO):
            r = _apple(client)
        assert fired["done"] and LOST in caplog.text
        assert r.status_code == 200, r.text
        users = _users(db)
        assert len(users) == 1
        assert _signed_in_as(r) == str(users[0].id)

    @pytest.mark.parametrize(
        ("provider", "rival"),
        [("google", {"google_id": GOOGLE_SUB}), ("apple", {"apple_id": APPLE_SUB})],
    )
    def test_business_step_second_tab_signs_in(
        self, client, db, race, providers, caplog, provider, rival
    ):
        fired = race(email_verified=True, **rival)
        with caplog.at_level(logging.INFO):
            r = _business(client, provider)
        assert fired["done"] and LOST in caplog.text
        assert r.status_code == 200, r.text
        users = _users(db)
        assert len(users) == 1
        assert _signed_in_as(r) == str(users[0].id)

    def test_provider_id_owner_wins_over_email_owner(
        self, client, db, race, providers, caplog
    ):
        """Email held by a password row, this Google id by another row: the
        session goes to the Google-id owner, as on the non-race path (the
        provider id is looked up first), and the password row is untouched."""
        fired = race(
            password_hash="$2b$12$placeholder",
            extra_rows=[{"email": "other-3883@example.com", "google_id": GOOGLE_SUB}],
        )
        with caplog.at_level(logging.INFO):
            r = _google(client)
        assert fired["done"] and LOST in caplog.text
        assert r.status_code == 200, r.text
        db.expire_all()
        owner = db.query(User).filter(User.google_id == GOOGLE_SUB).one()
        assert _signed_in_as(r) == str(owner.id)
        password_row = _users(db)[0]
        assert (
            password_row.google_id is None and password_row.email_verified is not True
        )


class TestOtherIdentityWinsTheRace:
    """MEH-3104 cell: the rival holds this email with a DIFFERENT provider id."""

    @pytest.mark.parametrize(
        ("call", "rival"),
        [
            (_google, {"google_id": "g-someone-else"}),
            (_apple, {"apple_id": "a-someone-else"}),
            (lambda c: _business(c, "google"), {"google_id": "g-someone-else"}),
            (lambda c: _business(c, "apple"), {"apple_id": "a-someone-else"}),
        ],
        ids=["google", "apple", "business-google", "business-apple"],
    )
    def test_answers_409_and_links_nothing(
        self, client, db, race, providers, caplog, call, rival
    ):
        fired = race(**rival)
        with caplog.at_level(logging.INFO):
            r = call(client)
        assert fired["done"] and LOST in caplog.text
        assert r.status_code == 409, r.text
        assert "access_token" not in r.json()
        winner = _users(db)[0]
        assert winner.google_id == rival.get("google_id")
        assert winner.apple_id == rival.get("apple_id")
        assert winner.email_verified is not True


class TestLostRaceHousekeeping:
    def test_orphan_avatar_of_the_lost_row_is_destroyed(
        self, client, db, race, providers, monkeypatch
    ):
        url = "https://res.cloudinary.com/demo/image/upload/v1/avatars/race-3883.jpg"
        monkeypatch.setattr(auth_router, "_upload_google_avatar_or_none", lambda u: url)
        destroyed = []
        import app.cloudinary_utils as cu

        monkeypatch.setattr(cu, "destroy_image", lambda u, **kw: destroyed.append(u))
        race(password_hash="$2b$12$placeholder")
        r = _google(client)
        assert r.status_code == 409, r.text
        assert destroyed == [url]
        assert _users(db)[0].avatar_url is None

    def test_an_integrity_error_with_no_winner_is_not_swallowed(self, db):
        """No row owns the email or the provider id → the failure was some
        other constraint, and it must surface (not become a fake sign-in)."""
        db.add(User(email=EMAIL, name=None, role="consumer", google_id=GOOGLE_SUB))
        with pytest.raises(IntegrityError):
            signup_race.commit_new_oauth_user(db, EMAIL, User.google_id, GOOGLE_SUB)
        assert _users(db) == []


class TestNoRace:
    def test_a_plain_first_google_login_still_creates_the_account(
        self, client, db, providers, caplog
    ):
        with caplog.at_level(logging.INFO):
            r = _google(client)
        assert r.status_code == 200, r.text
        assert LOST not in caplog.text
        users = _users(db)
        assert len(users) == 1 and users[0].google_id == GOOGLE_SUB
