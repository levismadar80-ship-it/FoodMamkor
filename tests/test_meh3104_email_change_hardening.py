"""MEH-3104: three holes around changing the account email.

1. PATCH /users/me changed the email without the current password, so a
   stolen session could move the account to an attacker's address, ask for a
   password reset there, and take the account. A pending reset token for the
   old address also survived the change.
2. The Google / Apple email fallback refused only when the matched account had
   NO provider id (`if not user.google_id`); an account linked to a DIFFERENT
   Google / Apple identity passed, was marked verified, and was signed in.
3. The protected owner account (SUPER_ADMIN_EMAIL, exact match) lost its
   protection the moment its email changed.

Behaviour pinned, not implementation.
"""
from unittest.mock import patch

import pytest

from app.config import settings
from app.models.models import User
from app.routers import auth as auth_router
import app.routers.auth_register_producer as reg_router  # MEH-3293
from conftest import auth_header, make_user
from app.api_errors import detail_text

SEND = "app.routers.users_me.send_verify_email"
PASSWORD = "Zx7Yp9Mq2Lr4"  # guard-ok: test fixture, make_user default password, not a credential


def _patch(client, user, body):
    with patch(SEND) as send:
        res = client.patch("/users/me", json=body, headers=auth_header(user))
    return res, send


class TestEmailChangeNeedsThePassword:
    def test_no_password_changes_nothing(self, client, db):
        user = make_user(db, email="pw1@example.com", email_verified=True)
        res, send = _patch(client, user, {"email": "attacker@example.com"})
        assert res.status_code == 403, res.text
        db.refresh(user)
        assert user.email == "pw1@example.com"
        assert user.email_verified is True
        assert send.call_count == 0

    def test_wrong_password_changes_nothing(self, client, db):
        user = make_user(db, email="pw2@example.com", email_verified=True)
        res, _ = _patch(
            client, user, {"email": "attacker2@example.com", "current_password": "wrong-one-123"}
        )
        assert res.status_code == 403, res.text
        db.refresh(user)
        assert user.email == "pw2@example.com"

    def test_right_password_mails_a_link_to_the_new_address(self, client, db):
        user = make_user(db, email="pw3@example.com", email_verified=True)
        res, send = _patch(
            client, user, {"email": "pw3-new@example.com", "current_password": PASSWORD}
        )
        assert res.status_code == 200, res.text
        assert [c.args[0] for c in send.call_args_list] == ["pw3-new@example.com"]

    def test_same_address_needs_no_password(self, client, db):
        user = make_user(db, email="pw4@example.com")
        res, _ = _patch(client, user, {"email": "pw4@example.com", "name": "שם חדש"})
        assert res.status_code == 200, res.text

    def test_name_only_needs_no_password(self, client, db):
        user = make_user(db, email="pw5@example.com")
        res, _ = _patch(client, user, {"name": "שם אחר"})
        assert res.status_code == 200, res.text


class TestTheOwnerAccountKeepsItsAddress:
    def test_super_admin_cannot_change_email(self, client, db, monkeypatch):
        monkeypatch.setattr(settings, "super_admin_email", "owner@example.com")
        owner = make_user(db, email="owner@example.com", role="admin", email_verified=True)
        res, send = _patch(
            client, owner, {"email": "elsewhere@example.com", "current_password": PASSWORD}
        )
        assert res.status_code == 400, res.text
        # MEH-3600: the refusal reaches the user as Hebrew, not as a code string.
        assert detail_text(res.json()["detail"]) == "אי אפשר לשנות את כתובת המייל בחשבון הזה."
        db.refresh(owner)
        assert owner.email == "owner@example.com"
        assert send.call_count == 0


EMAIL = "linked@example.com"


@pytest.fixture
def oauth_ok(monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "dummy-google-id")
    monkeypatch.setattr(
        auth_router,
        "_verify_google_token",
        lambda token: {"sub": "g-attacker", "email": EMAIL, "name": "x"},
    )
    monkeypatch.setattr(
        reg_router,
        "_verify_google_token",
        lambda token: {"sub": "g-attacker", "email": EMAIL, "name": "x"},
    )
    monkeypatch.setattr(auth_router, "_upload_google_avatar_or_none", lambda url: None)
    monkeypatch.setattr(reg_router, "_upload_google_avatar_or_none", lambda url: None)
    monkeypatch.setattr(settings, "apple_client_id", "dummy-apple-id")
    monkeypatch.setattr(
        auth_router, "_verify_apple_token", lambda token: {"sub": "a-attacker", "email": EMAIL}
    )
    monkeypatch.setattr(
        reg_router, "_verify_apple_token", lambda token: {"sub": "a-attacker", "email": EMAIL}
    )


class TestProviderIdMustMatch:
    def test_google_linked_to_another_identity_is_refused(self, client, db, oauth_ok):
        victim = make_user(db, email=EMAIL)
        victim.google_id = "g-victim"
        db.commit()
        res = client.post("/auth/google", json={"id_token": "x"})
        assert res.status_code == 409, res.text
        assert "access_token" not in res.json()
        db.refresh(victim)
        assert victim.google_id == "g-victim"

    def test_apple_linked_to_another_identity_is_refused(self, client, db, oauth_ok):
        victim = make_user(db, email=EMAIL)
        victim.apple_id = "a-victim"
        db.commit()
        res = client.post("/auth/apple", json={"id_token": "x"})
        assert res.status_code == 409, res.text
        assert "access_token" not in res.json()

    def test_the_same_google_identity_still_signs_in(self, client, db, oauth_ok):
        user = make_user(db, email=EMAIL)
        user.google_id = "g-attacker"  # the identity the token carries
        db.commit()
        res = client.post("/auth/google", json={"id_token": "x"})
        assert res.status_code == 200, res.text


NOTICE = "app.services.address_move.send_email_changed_notice"


class TestOldAddressIsTold:
    """MEH-3104: the old address hears about the change, so a takeover is not
    silent. Refs MEH-4467: at the moment it moves, when the link is used."""

    def _run(self, client, user, body):
        with patch(SEND) as verify, patch(NOTICE) as notice:
            res = client.patch("/users/me", json=body, headers=auth_header(user))
            assert notice.call_count == 0, "nothing moved yet"
            for call in verify.call_args_list:
                link = client.post("/auth/verify-email", json={"token": call.args[2]})
                assert link.status_code == 200, link.text
        return res, verify, notice

    def test_a_real_change_mails_the_old_address(self, client, db):
        user = make_user(db, email="old1@example.com", email_verified=True)
        res, verify, notice = self._run(
            client, user, {"email": "new1@example.com", "current_password": PASSWORD}
        )
        assert res.status_code == 200, res.text
        assert notice.call_count == 1
        assert notice.call_args.args[:2] == ("old1@example.com", "new1@example.com")
        assert notice.call_args.kwargs["test_cause"] is False
        # The verify link still goes to the new address only.
        assert [c.args[0] for c in verify.call_args_list] == ["new1@example.com"]

    def test_a_name_sent_with_the_change_never_reaches_the_notice(self, client, db):
        user = make_user(db, email="old4@example.com")
        res, _, notice = self._run(
            client,
            user,
            {"email": "new4@example.com", "current_password": PASSWORD, "name": "זה עדכון שגרתי"},
        )
        assert res.status_code == 200, res.text
        assert notice.call_count == 1
        assert "זה עדכון שגרתי" not in repr(notice.call_args)

    def test_a_test_account_marks_the_notice_as_test(self, client, db):
        user = make_user(db, email="old5@example.com")
        user.is_test = True
        db.commit()
        res, _, notice = self._run(
            client, user, {"email": "new5@example.com", "current_password": PASSWORD}
        )
        assert res.status_code == 200, res.text
        assert notice.call_args.kwargs["test_cause"] is True

    def test_same_address_mails_nobody(self, client, db):
        user = make_user(db, email="old2@example.com")
        res, verify, notice = self._run(client, user, {"email": "old2@example.com"})
        assert res.status_code == 200, res.text
        assert (verify.call_count, notice.call_count) == (0, 0)

    def test_an_address_already_taken_mails_nobody(self, client, db):
        make_user(db, email="taken@example.com")
        user = make_user(db, email="old3@example.com")
        res, verify, notice = self._run(
            client, user, {"email": "taken@example.com", "current_password": PASSWORD}
        )
        assert res.status_code == 409, res.text
        assert (verify.call_count, notice.call_count) == (0, 0)

    def test_the_notice_shows_the_new_address_only_in_part(self, monkeypatch):
        from app.services import auth_emails

        sent = {}
        monkeypatch.setattr(
            auth_emails, "send_email", lambda to, subject, body, **kw: sent.update(to=to, body=body)
        )
        auth_emails.send_email_changed_notice("old@example.com", "noa.new@noa-cohen.me")
        assert sent["to"] == "old@example.com"
        assert "n***@n***.me" in sent["body"]
        assert "noa.new" not in sent["body"]
        assert "noa-cohen" not in sent["body"]
        assert "/contact" in sent["body"]
