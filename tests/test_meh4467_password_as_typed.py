"""ASVS 5.0 V6.2.8: the password that opens the account is the one she typed.

Sign-up, reset and change used to cut the spaces around a password while
sign-in did not, so a password saved with a space at its end (a phone keyboard
adds one after a suggested word) was refused at the next sign-in.
"""

import secrets
from datetime import timedelta
from unittest.mock import AsyncMock, patch

import pytest

from app.auth import verify_password
from app.models import User
from app.services import one_time_secret, password_policy
from app.utils.clock import utc_now
from tests.conftest import (
    make_user,
    valid_producer_register_payload,
    valid_user_register_payload,
)

PLAIN = secrets.token_urlsafe(12)
SPACED = f" {secrets.token_urlsafe(12)} "


@pytest.fixture(autouse=True)
def _no_network():
    with patch.object(
        password_policy, "_check_hibp", new=AsyncMock(return_value=False)
    ):
        yield


def _login(client, user, password):
    client.cookies.clear()
    return client.post("/auth/login", json={"email": user.email, "password": password})


def _change(client, user, new_password):
    res = _login(client, user, PLAIN)
    return client.patch(
        "/users/me/password",
        json={"current_password": PLAIN, "new_password": new_password},
        headers={"Authorization": f"Bearer {res.json()['access_token']}"},
        cookies={"__Secure-Fgp": res.cookies["__Secure-Fgp"]},
    )


def test_a_password_with_spaces_around_it_opens_the_account(client, db):
    user = make_user(db, password=PLAIN)
    assert _change(client, user, SPACED).status_code == 204
    assert _login(client, user, SPACED).status_code == 200
    assert _login(client, user, SPACED.strip()).status_code == 401


@pytest.mark.parametrize(
    ("path", "payload"),
    [
        ("/auth/register", valid_user_register_payload),
        ("/auth/register/producer", valid_producer_register_payload),
    ],
)
def test_sign_up_keeps_the_spaces_too(client, db, path, payload):
    body = payload() | {"password": SPACED, "phone": "0521234567"}
    assert client.post(path, json=body).status_code < 300
    user = db.query(User).filter(User.email == body["email"].lower()).one()
    assert verify_password(SPACED, user.password_hash)
    assert not verify_password(SPACED.strip(), user.password_hash)


def test_a_reset_keeps_the_spaces_too(client, db):
    user = make_user(db, password=PLAIN)
    token = secrets.token_urlsafe(32)
    user.reset_token = one_time_secret.token_hash(token)
    user.reset_token_expires_at = utc_now() + timedelta(minutes=30)
    db.commit()
    body = {"token": token, "new_password": SPACED}
    assert client.post("/auth/reset-password", json=body).status_code == 200
    assert _login(client, user, SPACED).status_code == 200


def test_spaces_do_not_make_a_short_password_long_enough(client, db):
    res = _change(client, make_user(db, password=PLAIN), "short-one   ")
    assert res.status_code == 422
    assert res.json()["detail"][0]["type"] == "string_too_short"


def test_the_current_password_with_a_space_is_not_a_new_one(client, db):
    """The reuse check still sees through the space, as before."""
    res = _change(client, make_user(db, password=PLAIN), PLAIN + " ")
    assert res.status_code >= 400
    assert "same_as_current" in res.text


def test_an_old_password_stored_without_its_spaces_still_opens(client, db):
    """Accounts from before the change hold the cut form, and sign in with it."""
    user = make_user(db, password=SPACED.strip())
    assert _login(client, user, SPACED.strip()).status_code == 200
