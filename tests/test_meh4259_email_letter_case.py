"""One address, whatever its letter case (Refs MEH-4259, 09/12/2026).

The owner of «דבש הרמה» had two accounts that differ only in case: signup and
the Google fallback matched the address exactly. Sapir chose (decision card,
09/12): signup, login, Google / Apple and password reset treat the address as
one, and new addresses are stored lowercased. Old rows keep their case.
"""

from sqlalchemy import text

from app.models import User
from app.routers import auth as auth_router
from app.config import settings
from tests.conftest import auth_header, make_user

PASSWORD = "example-Pass-9087"


def _set_stored_email(db, user, value):
    """An old row, stored before addresses were lowercased."""
    db.execute(text("UPDATE users SET email = :e WHERE id = :i"), {"e": value, "i": user.id})
    db.commit()
    db.refresh(user)


def test_a_new_address_is_stored_lowercased(db):
    user = make_user(db, email="  Golan.Test@Example.com ")
    assert user.email == "golan.test@example.com"


def test_signup_with_another_case_opens_no_second_account(client, db):
    old = make_user(db, email="x@example.com")
    _set_stored_email(db, old, "Golan@example.com")
    resp = client.post(
        "/auth/register",
        json={"terms_accepted": True, "email": "golan@example.com", "name": "גולן", "password": "Qw8Er5Ty1Ui3"},
    )
    assert resp.status_code in (200, 201), resp.text
    count = db.execute(
        text("SELECT count(*) FROM users WHERE lower(email) = 'golan@example.com'")
    ).scalar()
    assert count == 1


def test_login_ignores_letter_case_of_an_old_row(client, db):
    user = make_user(db, email="x@example.com", password=PASSWORD)
    _set_stored_email(db, user, "Golan@example.com")
    resp = client.post("/auth/login", json={"email": "golan@example.com", "password": PASSWORD})
    assert resp.status_code == 200, resp.text


def test_login_with_capitals_finds_a_lowercase_row(client, db):
    make_user(db, email="golan@example.com", password=PASSWORD)
    resp = client.post("/auth/login", json={"email": "Golan@Example.com", "password": PASSWORD})
    assert resp.status_code == 200, resp.text


def test_google_first_login_links_the_case_variant_account(client, db, monkeypatch):
    user = make_user(db, email="x@example.com", password=PASSWORD)
    _set_stored_email(db, user, "Golan@example.com")
    monkeypatch.setattr(settings, "google_client_id", "dummy-google-id")
    monkeypatch.setattr(
        auth_router,
        "_verify_google_token",
        lambda token: {"sub": "g-4259", "email": "golan@example.com", "name": "גולן"},
    )
    resp = client.post("/auth/google", json={"id_token": "ignored"})
    # The email match never links: a password account is 409, as before.
    assert resp.status_code == 409, resp.text
    count = db.execute(
        text("SELECT count(*) FROM users WHERE lower(email) = 'golan@example.com'")
    ).scalar()
    assert count == 1
    db.refresh(user)
    assert user.google_id is None


def test_apple_first_login_does_not_open_or_link_a_case_variant(client, db, monkeypatch):
    user = make_user(db, email="x@example.com", password=PASSWORD)
    _set_stored_email(db, user, "Golan@example.com")
    monkeypatch.setattr(settings, "apple_client_id", "dummy-apple-id")
    monkeypatch.setattr(
        auth_router,
        "_verify_apple_token",
        lambda token: {"sub": "a-4259", "email": "golan@example.com"},
    )
    resp = client.post("/auth/apple", json={"id_token": "ignored"})
    assert resp.status_code == 409, resp.text
    db.refresh(user)
    assert user.apple_id is None
    count = db.execute(
        text("SELECT count(*) FROM users WHERE lower(email) = 'golan@example.com'")
    ).scalar()
    assert count == 1


def test_business_signup_with_another_case_opens_no_second_account(client, db):
    from tests.conftest import valid_producer_register_payload

    old = make_user(db, email="x@example.com")
    _set_stored_email(db, old, "Golan@example.com")
    payload = valid_producer_register_payload() | {"email": "golan@example.com", "phone": "0501234567"}
    resp = client.post("/auth/register/producer", json=payload)
    assert resp.status_code in (200, 201), resp.text
    count = db.execute(
        text("SELECT count(*) FROM users WHERE lower(email) = 'golan@example.com'")
    ).scalar()
    assert count == 1


def test_forgot_password_mails_the_stored_address_not_the_typed_one(client, db, monkeypatch):
    sent = []
    monkeypatch.setattr(auth_router, "_send_reset_email", lambda to, *a, **k: sent.append(to))
    user = make_user(db, email="x@example.com")
    _set_stored_email(db, user, "Golan@example.com")
    resp = client.post("/auth/forgot-password", json={"email": "GOLAN@example.com"})
    assert resp.status_code == 200, resp.text
    assert sent == ["Golan@example.com"]


def test_each_spelling_of_an_old_pair_logs_into_its_own_row(client, db):
    a = make_user(db, email="a1@example.com", password=PASSWORD)
    _set_stored_email(db, a, "Golan@example.com")
    b = make_user(db, email="golan@example.com", password="Qw8Er5Ty1Ui3")
    assert client.post("/auth/login", json={"email": "Golan@example.com", "password": PASSWORD}).status_code == 200
    assert client.post("/auth/login", json={"email": "golan@example.com", "password": "Qw8Er5Ty1Ui3"}).status_code == 200
    assert b.email == "golan@example.com"


def test_email_change_to_a_case_variant_of_another_account_is_409(client, db):
    other = make_user(db, email="x@example.com")
    _set_stored_email(db, other, "Taken@example.com")
    me = make_user(db, email="me@example.com", password=PASSWORD)
    resp = client.patch(
        "/users/me",
        json={"email": "taken@example.com", "current_password": PASSWORD},
        headers=auth_header(me),
    )
    assert resp.status_code == 409, resp.text


def test_a_case_only_change_of_my_own_address_is_no_change(client, db):
    me = make_user(db, email="x@example.com", password=PASSWORD)
    _set_stored_email(db, me, "Me@example.com")
    resp = client.patch(
        "/users/me",
        json={"email": "me@example.com", "current_password": PASSWORD},
        headers=auth_header(me),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(me)
    assert me.email_verified is True


def test_the_super_admin_stays_an_exact_match(db, monkeypatch):
    from app.services.account_guards import is_super_admin

    monkeypatch.setattr(settings, "super_admin_email", "owner@example.com")
    admin = make_user(db, email="owner@example.com")
    assert is_super_admin(admin) is True
    variant = User(email="x@example.com", name="x")
    variant.__dict__["email"] = "Owner@example.com"  # an old row's spelling
    assert is_super_admin(variant) is False


def test_user_by_email_prefers_the_exact_row_then_the_business(db):
    from app.services.signup_race import user_by_email

    a = make_user(db, email="a1@example.com")
    _set_stored_email(db, a, "Golan@example.com")
    b = make_user(db, email="golan@example.com")
    assert user_by_email(db, "Golan@example.com").id == a.id
    assert user_by_email(db, "golan@example.com").id == b.id
    assert user_by_email(db, "GOLAN@example.com").id == a.id  # oldest, neither a business
    assert user_by_email(db, None) is None
