"""
Module:   test_meh4865_session_max_age
Purpose:  A sign-in ends 180 days after it began, however often the site is
          opened (ASVS 5.0 7.3.2). Before this each refresh gave 14 new days,
          so a stolen phone that opened the site stayed signed in forever.
Touches:  The test database (one user).
Related:  backend/app/auth.py::create_refresh_token ·
          backend/app/routers/auth.py::refresh_token ·
          tests/test_meh3295_auth_tokens.py.
History:  MEH-4865 (creation, 26/12/2026).
"""

from __future__ import annotations

import time

import pytest

from app import auth
from app.config import settings
from app.routers import producer_owner_invite_existing
from tests.conftest import make_user, valid_producer_register_payload
from tests.test_producer_owner_invite import approved, invite

DAY = 24 * 3600
PASSWORD = "Zx7-example-Yp9"


def _refresh(client, token):
    # A clean jar: only the cookie this call sends counts.
    client.cookies.clear()
    r = client.post(
        "/auth/refresh", headers={"Cookie": f"{auth.REFRESH_COOKIE}={token}"}
    )
    new = r.cookies.get(auth.REFRESH_COOKIE)
    return r, (auth.decode_refresh_token(new) if new else None)


def _token(user, *, days_ago: float) -> str:
    return auth.create_refresh_token(
        user.id, user.token_version, auth_time=int(time.time() - days_ago * DAY)
    )


@pytest.mark.parametrize(
    "days_ago,days_left",
    [(0, 14), (100, 14), (166, 14), (170, 10), (179, 1)],
)
def test_a_refresh_never_outlives_180_days_from_the_sign_in(
    client, db, days_ago, days_left
):
    user = make_user(db)
    r, claims = _refresh(client, _token(user, days_ago=days_ago))
    assert r.status_code == 200, r.text
    assert claims["exp"] - time.time() == pytest.approx(days_left * DAY, abs=60)
    # The refresh continues the sign-in; it does not start a new one.
    assert time.time() - claims["auth_time"] == pytest.approx(days_ago * DAY, abs=60)


def test_after_180_days_the_next_refresh_asks_to_sign_in_again(client, db):
    user = make_user(db)
    r, claims = _refresh(client, _token(user, days_ago=180.01))
    assert r.status_code == 401
    assert claims is None


def test_a_token_from_before_the_change_is_not_signed_out(client, db):
    """It has no auth_time. It counts from its first refresh, and from then on
    the count is kept, so it cannot slide forever either."""
    from joserfc import jwt

    user = make_user(db)
    now = int(time.time())
    old = jwt.encode(
        {"alg": settings.algorithm},
        {
            "sub": str(user.id),
            "exp": now + DAY,
            "iat": now - 13 * DAY,
            "tv": user.token_version,
            "scope": "refresh",
        },
        auth._jwt_key(),
    )
    r, claims = _refresh(client, old)
    assert r.status_code == 200, r.text
    assert claims["auth_time"] == pytest.approx(now, abs=60)


def test_a_new_sign_in_starts_a_new_count(client, db):
    user = make_user(db, password=PASSWORD)
    r = client.post("/auth/login", json={"email": user.email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    claims = auth.decode_refresh_token(r.cookies[auth.REFRESH_COOKIE])
    assert claims["auth_time"] == pytest.approx(time.time(), abs=60)


def test_signing_out_everywhere_does_not_start_a_new_count(client, db):
    """It asks for no password, so a lost phone could use it to stay signed in
    for ever. The access token carries the date, so leaving the cookie out
    changes nothing."""
    user = make_user(db)
    r, _ = _refresh(client, _token(user, days_ago=170))
    bearer = {"Authorization": f"Bearer {r.json()['access_token']}"}
    client.cookies.clear()
    fgp = f"__Secure-Fgp={r.cookies['__Secure-Fgp']}"
    r = client.post("/auth/logout-all-devices", headers={**bearer, "Cookie": fgp})
    assert r.status_code == 200, r.text
    claims = auth.decode_refresh_token(r.cookies[auth.REFRESH_COOKIE])
    assert claims["exp"] - time.time() == pytest.approx(10 * DAY, abs=60)
    # And the next access token still knows the date.
    r, claims = _refresh(client, r.cookies[auth.REFRESH_COOKIE])
    assert time.time() - claims["auth_time"] == pytest.approx(170 * DAY, abs=60)


def _bearer(client, user, *, days_ago):
    """The header of someone who signed in `days_ago` days ago, as the site
    sends it: the access token carries the date, and is bound to its cookie."""
    r, _ = _refresh(client, _token(user, days_ago=days_ago))
    client.cookies.clear()
    return {
        "Authorization": f"Bearer {r.json()['access_token']}",
        "Cookie": f"__Secure-Fgp={r.cookies['__Secure-Fgp']}",
    }


def _days_since_sign_in(r) -> float:
    claims = auth.decode_refresh_token(r.cookies[auth.REFRESH_COOKIE])
    return (time.time() - claims["auth_time"]) / DAY


def test_adding_a_business_does_not_start_a_new_count(client, db):
    """It asks for no password."""
    user = make_user(db, role="consumer")
    header = _bearer(client, user, days_ago=170)
    body = {
        k: v
        for k, v in valid_producer_register_payload().items()
        if k not in ("email", "name", "password")
    }
    r = client.post(
        "/auth/register/producer", json=body | {"phone": "0521234567"}, headers=header
    )
    assert r.status_code == 200, r.text
    assert _days_since_sign_in(r) == pytest.approx(170, abs=0.01)


def test_accepting_an_invite_does_not_start_a_new_count(client, db, monkeypatch):
    """The code goes to the account's address; it is not the password."""
    codes = []
    monkeypatch.setattr(
        producer_owner_invite_existing,
        "send_owner_invite_code_email",
        lambda *a, **k: codes.append(a[2]),
    )
    user = make_user(db, role="consumer", email="invited-4865@example.com")
    _, token = invite(client, db, approved(db))
    header = _bearer(client, user, days_ago=170)
    url = "/auth/owner-invite"
    r = client.post(f"{url}/email-code-existing", json={"token": token}, headers=header)
    assert r.status_code == 200, r.text
    r = client.post(
        f"{url}/accept-existing",
        json={
            "token": token,
            "code": codes[0],
            "terms_accepted": True,
            "declaration_accepted": True,
        },
        headers=header,
    )
    assert r.status_code == 200, r.text
    assert _days_since_sign_in(r) == pytest.approx(170, abs=0.01)


def test_an_access_token_does_not_outlive_the_sign_in(db):
    """Otherwise «sign out everywhere» every 14 minutes, on the access token
    alone, would carry on past the 180 days."""
    from joserfc import jwt

    user = make_user(db)
    began = int(time.time() - 180 * DAY + 60)
    token = auth.create_access_token(user.id, user.token_version, auth_time=began)
    claims = jwt.decode(token, auth._jwt_key(), algorithms=[settings.algorithm]).claims
    assert claims["exp"] - time.time() == pytest.approx(60, abs=10)
