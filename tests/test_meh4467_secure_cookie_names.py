"""ASVS 5.0 V3.3.1: every cookie the API sets is Secure and named `__Secure-`.

The prefix makes the browser refuse a cookie of that name from a plain-http
page or a sibling host. The sign-in cookie used to be `refresh_token`; people
who are signed in when the new name ships must stay signed in, so the old name
is still read until its dated removal (app/auth.py).
"""

import re
import secrets
from pathlib import Path

from app.auth import (
    LEGACY_REFRESH_COOKIE,
    REFRESH_COOKIE,
)
from tests.conftest import make_user

APP = Path(__file__).resolve().parent.parent / "backend" / "app"
PASSWORD = secrets.token_urlsafe(12)


def _login(client, db):
    user = make_user(db, password=PASSWORD)
    res = client.post("/auth/login", json={"email": user.email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    return res


def _set_cookies(res) -> dict[str, str]:
    """name -> the whole Set-Cookie line."""
    return {line.split("=", 1)[0]: line for line in res.headers.get_list("set-cookie")}


def test_every_cookie_a_login_sets_has_the_prefix(client, db):
    live = {
        name: line
        for name, line in _set_cookies(_login(client, db)).items()
        if "max-age=0" not in line.lower()
    }
    assert set(live) == {REFRESH_COOKIE, "__Secure-Fgp"}
    for name, line in live.items():
        assert name.startswith("__Secure-")
        assert "; secure" in line.lower()


def test_no_set_cookie_call_uses_an_unprefixed_name():
    """The rule for the next cookie: the name is a constant or a literal that
    starts with `__Secure-`. Reads source because the property is «every
    call, a new one included»."""
    calls = []
    for path in APP.rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        for m in re.finditer(r"\.set_cookie\(\s*(?:key=)?([^,\s]+)", text):
            name = m.group(1)
            if not name.startswith(('"', "'")):
                const = re.search(rf'^{re.escape(name)} = "([^"]+)"', text, re.M)
                assert const, f"{path}: cookie name {name} is not a constant here"
                name = const.group(1)
            calls.append((path.name, name.strip("\"'")))
    assert len(calls) >= 3  # sign-in, fingerprint, signup marker
    assert [c for c in calls if not c[1].startswith("__Secure-")] == []


def test_someone_signed_in_under_the_old_name_stays_signed_in(client, db):
    value = _login(client, db).cookies.get(REFRESH_COOKIE)
    client.cookies.clear()
    res = client.post("/auth/refresh", cookies={LEGACY_REFRESH_COOKIE: value})
    assert res.status_code == 200
    cookies = _set_cookies(res)
    assert REFRESH_COOKIE in cookies
    # ...and the old cookie is gone, so logging out later leaves nothing behind.
    old = cookies[LEGACY_REFRESH_COOKIE].lower()
    assert "max-age=0" in old and "path=/api/auth" in old


def test_the_new_name_wins_over_the_old_one(client, db):
    value = _login(client, db).cookies.get(REFRESH_COOKIE)
    client.cookies.clear()
    res = client.post(
        "/auth/refresh",
        cookies={REFRESH_COOKIE: "junk", LEGACY_REFRESH_COOKIE: value},
    )
    assert res.status_code == 401


def test_logout_deletes_both_names(client):
    cookies = _set_cookies(client.post("/auth/logout"))
    for name in (REFRESH_COOKIE, LEGACY_REFRESH_COOKIE, "__Secure-Fgp"):
        assert "max-age=0" in cookies[name].lower(), name
