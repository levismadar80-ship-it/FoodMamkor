"""
Module:   test_meh4467_email_change_confirm
Purpose:  The account's address changes when the link mailed to the NEW address
          is used, and not before (Sapir, 30/12/2026: «כן, רק אחרי אישור»).
          What the click does, and everything that makes a waiting change die.
Touches:  the test database, through the real routes (the sends are replaced).
Does NOT: check who may ask (password, Google, owner account):
          test_meh3095_*, test_meh3104_*, test_meh3425_*.
Related:  backend/app/services/email_change.py, routers/auth.py
          `_use_verify_token` and services/address_move.py.
History:  Refs MEH-4467 (creation, 30/12/2026).
"""

from datetime import timedelta
from unittest.mock import patch

import pytest
from sqlalchemy.exc import IntegrityError

from app.auth import create_refresh_token
from app.config import settings
from app.models import User
from app.models.email_events import EmailEvent
from app.models.producer_staff import ProducerStaff
from app.routers import auth as auth_router
from app.services import auth_emails, email_change, one_time_secret
from app.services.buyer_language import account_words
from app.services.email_failure_digest import (
    email_undeliverable,
    undeliverable_addresses,
)
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

SEND = "app.routers.users_me.send_verify_email"
NOTICE = "app.services.address_move.send_email_changed_notice"
PASSWORD = "Zx7Yp9Mq2Lr4"  # guard-ok: test fixture password (conftest make_user default), not a credential
OLD, NEW = "old@example.com", "new@example.com"
REFRESH, FGP = "__Secure-Refresh", "__Secure-Fgp"


@pytest.fixture
def user(db):
    return make_user(db, email=OLD, email_verified=True)


def _ask(client, user, email=NEW) -> str:
    """Ask for the change; returns the token of the mailed link."""
    with patch(SEND) as send:
        res = client.patch(
            "/users/me",
            json={"email": email, "current_password": PASSWORD},
            headers=auth_header(user),
        )
    assert res.status_code == 200, res.text
    return send.call_args.args[2]


def _click(client, token, cookies=None):
    client.cookies.clear()
    with patch(NOTICE) as notice:
        res = client.post(
            "/auth/verify-email", json={"token": token}, cookies=cookies or {}
        )
    return res, notice


def _set_cookie(response, name):
    for header in response.headers.get_list("set-cookie"):
        if header.startswith(f"{name}="):
            return header.split("=", 1)[1].split(";")[0]
    return None


def _login(client, email):
    client.cookies.clear()
    return client.post("/auth/login", json={"email": email, "password": PASSWORD})


def _me(client, user):
    return client.get("/auth/me", headers=auth_header(user)).json()


class TestUntilTheClick:
    def test_sign_in_and_mail_stay_on_the_old_address(self, client, db, user):
        _ask(client, user)
        assert _login(client, OLD).status_code == 200
        assert _login(client, NEW).status_code == 401
        me = _me(client, user)
        assert (me["email"], me["pending_email"]) == (OLD, NEW)

    def test_a_reset_asked_for_the_new_address_reaches_nobody(self, client, user):
        _ask(client, user)
        with patch.object(auth_router, "_send_reset_email") as mail:
            client.post("/auth/forgot-password", json={"email": NEW})
        assert mail.call_count == 0

    def test_nothing_waits_for_an_account_that_did_not_ask(self, client, user):
        assert _me(client, user)["pending_email"] is None


class TestTheClick:
    def test_the_account_moves_and_the_old_address_is_told(self, client, db, user):
        user.reset_token = one_time_secret.token_hash("reset-to-the-old-address")
        user.reset_token_expires_at = utc_now() + timedelta(hours=1)
        user.email_verify_token = one_time_secret.token_hash("verify-the-old-address")
        user.email_verify_expires = utc_now() + timedelta(hours=1)
        db.commit()
        before = user.token_version
        res, notice = _click(client, _ask(client, user))
        assert res.status_code == 200, res.text
        assert notice.call_args.args[:2] == (OLD, NEW)
        db.refresh(user)
        assert (user.email, user.email_verified) == (NEW, True)
        assert (user.reset_token, user.email_verify_token) == (None, None)
        assert (user.pending_email, user.pending_email_token) == (None, None)
        assert user.token_version == before + 1
        assert _login(client, NEW).status_code == 200
        assert _login(client, OLD).status_code == 401

    def test_it_proves_the_address_of_an_account_never_verified(self, client, db):
        """A typing mistake at sign-up: this is how she gets out of it."""
        typo = make_user(db, email="typo@example.com", email_verified=False)
        res, _ = _click(client, _ask(client, typo))
        assert res.status_code == 200, res.text
        db.refresh(typo)
        assert (typo.email, typo.email_verified) == (NEW, True)

    def test_the_link_works_once(self, client, user):
        token = _ask(client, user)
        assert _click(client, token)[0].status_code == 200
        res, notice = _click(client, token)
        assert res.status_code == 404
        assert notice.call_count == 0

    def test_the_stored_hash_is_not_a_link(self, client, db, user):
        _ask(client, user)
        db.refresh(user)
        assert _click(client, user.pending_email_token)[0].status_code == 404

    def test_the_old_get_address_moves_it_too(self, client, db, user):
        token = _ask(client, user)
        client.cookies.clear()
        with patch(NOTICE):
            res = client.get("/auth/verify-email", params={"token": token})
        assert res.status_code == 200, res.text
        db.refresh(user)
        assert user.email == NEW

    @pytest.mark.parametrize("owns, left", [(True, 0), (False, 1)])
    def test_an_owner_moving_in_ends_the_staff_invites_sent_there(
        self, client, db, user, owns, left
    ):
        """MEH-4138: as at a first verification. A customer keeps hers."""
        inviter = make_producer(db, name="Inviter")
        db.add(
            ProducerStaff(
                producer_id=inviter.id,
                invited_email=NEW,
                status="pending",
                token_hash="hash-of-an-invite",
                expires_at=utc_now() + timedelta(days=7),
            )
        )
        if owns:
            user.producer_id = make_producer(db, name="Hers").id
        db.commit()
        res, _ = _click(client, _ask(client, user))
        assert res.status_code == 200, res.text
        assert db.query(ProducerStaff).filter_by(invited_email=NEW).count() == left


class TestWhoStaysSignedIn:
    def _cookies(self, owner):
        return {REFRESH: create_refresh_token(owner.id, owner.token_version)}

    def test_the_browser_that_asked_goes_on(self, client, db, user):
        token = _ask(client, user)
        old = self._cookies(user)
        res, _ = _click(client, token, old)
        assert res.status_code == 200, res.text
        fresh = {REFRESH: _set_cookie(res, REFRESH), FGP: _set_cookie(res, FGP)}
        assert all(fresh.values())
        client.cookies.clear()
        me = client.get(
            "/auth/me",
            headers={"Authorization": f"Bearer {res.json()['access_token']}"},
            cookies={FGP: fresh[FGP]},
        )
        assert me.status_code == 200, me.text
        assert me.json()["email"] == NEW
        client.cookies.clear()
        assert client.post("/auth/refresh", cookies=fresh).status_code == 200
        client.cookies.clear()
        stale = {**fresh, **old}
        assert client.post("/auth/refresh", cookies=stale).status_code == 401

    def test_another_browser_is_told_and_not_signed_in(self, client, user):
        res, _ = _click(client, _ask(client, user))
        assert res.status_code == 200
        assert "access_token" not in res.json()
        assert "set-cookie" not in res.headers

    def test_someone_else_signed_in_there_is_left_alone(self, client, db, user):
        other = make_user(db, email="other@example.com")
        res, _ = _click(client, _ask(client, user), self._cookies(other))
        assert res.status_code == 200
        assert "access_token" not in res.json()
        assert "set-cookie" not in res.headers

    def test_a_session_already_signed_out_is_not_revived(self, client, db, user):
        dead = {REFRESH: create_refresh_token(user.id, (user.token_version or 1) - 1)}
        res, _ = _click(client, _ask(client, user), dead)
        assert res.status_code == 200
        assert "access_token" not in res.json()


def _expired(client, db, user):
    user.pending_email_expires = utc_now() - timedelta(minutes=1)
    db.commit()


def _password_changed(client, db, user):
    res = client.patch(
        "/users/me/password",
        json={"current_password": PASSWORD, "new_password": "Qw8Er5Ty2Ui9"},
        headers=auth_header(user),
    )
    assert res.status_code in (200, 204), res.text


def _password_reset(client, db, user):
    user.reset_token = one_time_secret.token_hash("the-reset-link")
    user.reset_token_expires_at = utc_now() + timedelta(hours=1)
    db.commit()
    res = client.post(
        "/auth/reset-password",
        json={"token": "the-reset-link", "new_password": "Qw8Er5Ty2Ui9"},
    )
    assert res.status_code in (200, 204), res.text


def _signed_out_everywhere(client, db, user):
    res = client.post("/auth/logout-all-devices", headers=auth_header(user))
    assert res.status_code in (200, 204), res.text


def _google_linked(client, db, user):
    user.google_id = "google-since"
    db.commit()


def _became_the_owner_account(client, db, user):
    settings.super_admin_email = OLD


def _blocked(client, db, user):
    user.is_blocked = True
    db.commit()


class TestAWaitingChangeDies:
    @pytest.mark.parametrize(
        "meanwhile",
        [
            _expired,
            _password_changed,
            _password_reset,
            _signed_out_everywhere,
            _google_linked,
            _became_the_owner_account,
            _blocked,
        ],
    )
    def test_the_link_moves_nothing(self, client, db, user, monkeypatch, meanwhile):
        monkeypatch.setattr(settings, "super_admin_email", settings.super_admin_email)
        token = _ask(client, user)
        meanwhile(client, db, user)
        res, notice = _click(client, token)
        assert res.status_code == 410, res.text
        assert notice.call_count == 0
        db.refresh(user)
        assert user.email == OLD

    def test_a_second_wish_kills_the_first_link(self, client, db, user):
        first = _ask(client, user, "first@example.com")
        second = _ask(client, user, "second@example.com")
        assert _click(client, first)[0].status_code == 404
        assert _click(client, second)[0].status_code == 200
        db.refresh(user)
        assert user.email == "second@example.com"

    @pytest.mark.parametrize("theirs", [NEW, NEW.upper()])
    def test_someone_took_the_address_meanwhile(self, client, db, user, theirs):
        token = _ask(client, user)
        make_user(db, email=theirs)
        res, notice = _click(client, token)
        assert res.status_code == 409, res.text
        assert res.json()["detail"] == email_change.TAKEN_DETAIL
        assert notice.call_count == 0

    def test_two_people_want_one_address(self, client, db, user):
        """Nobody is refused at asking: the one who reads the mailbox gets it."""
        rival = make_user(db, email="rival@example.com")
        mine, theirs = _ask(client, user), _ask(client, rival)
        assert _click(client, theirs)[0].status_code == 200
        assert _click(client, mine)[0].status_code == 409

    def test_the_address_is_taken_between_the_check_and_the_write(
        self, client, db, user, monkeypatch
    ):
        token = _ask(client, user)
        make_user(db, email=NEW)
        monkeypatch.setattr(email_change, "user_by_email", lambda *_: None)
        res, notice = _click(client, token)
        assert res.status_code == 409, res.text
        assert notice.call_count == 0


def test_the_database_alone_refuses_two_accounts_on_one_address(db, user):
    """What the test above leans on."""
    make_user(db, email=NEW)
    with pytest.raises(IntegrityError):
        db.query(User).filter(User.id == user.id).update({"email": NEW})
    db.rollback()


def test_the_first_verification_still_works_while_a_change_waits(client, db):
    """Two links, two meanings: the one of the old address proves the old one."""
    fresh = make_user(db, email=OLD, email_verified=False)
    fresh.email_verify_token = one_time_secret.token_hash("sign-up-link")
    fresh.email_verify_expires = utc_now() + timedelta(hours=1)
    db.commit()
    token = _ask(client, fresh)
    assert _click(client, "sign-up-link")[0].status_code == 200
    db.refresh(fresh)
    assert (fresh.email, fresh.email_verified) == (OLD, True)
    assert _click(client, token)[0].status_code == 200


class TestSendAgain:
    """An account never verified, with a typing mistake in its address: «send
    again» must not mail the address she cannot read."""

    def _again(self, client, user):
        with patch.object(auth_router, "_send_verify_email") as send:
            res = client.post("/auth/resend-verify", headers=auth_header(user))
        assert res.status_code == 200, res.text
        return send.call_args

    @pytest.mark.parametrize("late", [False, True])
    def test_it_goes_to_the_address_that_waits(self, client, db, late):
        typo = make_user(db, email="typo@example.com", email_verified=False)
        first = _ask(client, typo)
        if late:
            _expired(client, db, typo)
        sent = self._again(client, typo)
        assert (sent.args[0], sent.kwargs["moving"]) == (NEW, True)
        assert _click(client, first)[0].status_code == 404
        assert _click(client, sent.args[2])[0].status_code == 200
        db.refresh(typo)
        assert (typo.email, typo.email_verified) == (NEW, True)

    def test_a_wish_that_died_is_not_revived(self, client, db):
        user = make_user(db, email=OLD, email_verified=False)
        _ask(client, user)
        _password_changed(client, db, user)
        db.refresh(user)
        sent = self._again(client, user)
        assert (sent.args[0], sent.kwargs["moving"]) == (OLD, False)


def test_the_current_address_sent_again_drops_the_change(client, db, user):
    token = _ask(client, user)
    with patch(SEND) as send:
        res = client.patch("/users/me", json={"email": OLD}, headers=auth_header(user))
    assert res.status_code == 200, res.text
    assert res.json()["pending_email"] is None
    assert send.call_count == 0
    assert _click(client, token)[0].status_code == 404


@pytest.mark.parametrize("bounced_after", [False, True])
def test_a_bounce_of_the_old_address_is_not_held_against_the_new_one(
    client, db, user, bounced_after
):
    def bounce(name):
        db.add(EmailEvent(svix_id=name, event_type="email.bounced", user_id=user.id))
        db.commit()

    bounce("old")
    assert email_undeliverable(db, user.id) is True
    assert _click(client, _ask(client, user))[0].status_code == 200
    db.expire_all()
    if bounced_after:
        bounce("new")
    assert email_undeliverable(db, user.id) is bounced_after
    assert undeliverable_addresses(db) == ({NEW} if bounced_after else set())


@pytest.mark.parametrize("locale", ["he", "en"])
def test_the_mail_says_that_an_account_moves(monkeypatch, locale):
    sent = []
    monkeypatch.setattr(settings, "resend_api_key", "test-key")
    monkeypatch.setattr(auth_emails, "send_email", lambda *a, **k: sent.append((a, k)))
    for moving in (False, True):
        auth_emails.send_verify_email(NEW, "Dana", "t", locale=locale, moving=moving)
    words = account_words(locale)
    (sign_up, _), (move, extra) = sent
    assert (sign_up[1], move[1]) == (words.VERIFY_SUBJECT, words.MOVE_SUBJECT)
    for text in (move[2], extra["html"]):
        assert words.MOVE_NOT_YOU.split(",")[0] in text.replace("&#x27;", "'")
        assert words.VERIFY_NOT_YOU not in text
