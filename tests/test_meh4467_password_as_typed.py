"""ASVS 5.0 V6.2.8: the password that opens the account is the one she typed.

Sign-up, reset and change used to cut the spaces around a password while
sign-in did not, so a password saved with a space at its end (a phone keyboard
adds one after a suggested word) was refused at the next sign-in.
"""

import secrets
from unittest.mock import AsyncMock, patch

import pytest

from app.services import password_policy
from tests.conftest import make_user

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
