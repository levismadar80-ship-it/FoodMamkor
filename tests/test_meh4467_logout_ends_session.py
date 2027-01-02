"""ASVS 5.0 V7.4.1 / V7.2.4: signing out ends the session on the server too.

Logging out used to delete the cookies in the browser and nothing else, so a
copy of the refresh cookie kept opening the account for 14 days. A session now
has an id (`sid`) that every token of it carries; signing out records the id
(models/oauth.py), and signing in again ends the session before it.
"""

import ast
import secrets
import uuid
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy.exc import OperationalError

from app import auth as auth_module
from app.auth import REFRESH_COOKIE
from app.models.oauth import EndedSession
from app.services.retention_purge import run_purge
from app.utils.clock import utc_now
from tests._test_producer_owner_invite__common import (
    _ACCEPT_URL,
    approved,
    arm_code,
    invite,
    valid_accept_payload,
)
from tests.conftest import make_user

APP = Path(__file__).resolve().parents[1] / "backend" / "app"
PASSWORD = secrets.token_urlsafe(12)
FGP = "__Secure-Fgp"


class Session:
    """What a browser (or whoever copied it) holds: two cookies and a token."""

    def __init__(self, res):
        assert res.status_code == 200, res.text
        self.cookies = {n: res.cookies.get(n) for n in (REFRESH_COOKIE, FGP)}
        assert all(self.cookies.values())
        self.token = res.json()["access_token"]


@pytest.fixture
def user(db):
    return make_user(db, password=PASSWORD)


@pytest.fixture
def web(client):
    """Requests that carry exactly one session, never the client's own jar."""

    class Web:
        def login(self, user, session=None):
            return self._post(
                "/auth/login", session, {"email": user.email, "password": PASSWORD}
            )

        def refresh(self, session):
            return self._post("/auth/refresh", session)

        def logout(self, session):
            return self._post("/auth/logout", session)

        def me(self, session):
            client.cookies.clear()
            return client.get(
                "/auth/me",
                headers={"Authorization": f"Bearer {session.token}"},
                cookies=session.cookies,
            ).status_code

        def _post(self, path, session, json=None):
            client.cookies.clear()
            res = client.post(
                path, json=json, cookies=session.cookies if session else None
            )
            client.cookies.clear()
            return res

    return Web()


def test_a_copied_session_is_dead_after_logout(web, user):
    first = Session(web.login(user))
    rotated = Session(web.refresh(first))
    # CONTROL: both copies work until the logout.
    assert web.me(first) == web.me(rotated) == 200

    assert web.logout(rotated).status_code == 204

    # The copy taken BEFORE the rotation dies with the one that logged out.
    for copy in (first, rotated):
        assert web.refresh(copy).status_code == 401
        assert web.me(copy) == 401


def test_a_copy_that_rotated_itself_dies_too(web, user):
    mine = Session(web.login(user))
    thief = Session(web.refresh(mine))
    web.logout(mine)
    assert web.refresh(thief).status_code == 401
    assert web.me(thief) == 401


def test_the_other_device_stays_signed_in(web, user):
    phone, laptop = Session(web.login(user)), Session(web.login(user))
    web.logout(phone)
    assert web.me(laptop) == 200
    assert web.refresh(laptop).status_code == 200


def test_signing_in_again_ends_the_session_before_it(web, user):
    old = Session(web.login(user))
    new = Session(web.login(user, session=old))
    assert web.me(old) == 401
    assert web.refresh(old).status_code == 401
    assert web.me(new) == 200


def test_accepting_an_owner_invite_ends_the_session_before_it(web, user, db, client):
    old = Session(web.login(user))
    _, token = invite(client, db, approved(db))
    code = arm_code(client, token)
    client.cookies.clear()
    body = valid_accept_payload(token, code)
    new = Session(client.post(_ACCEPT_URL, json=body, cookies=old.cookies))
    assert web.refresh(old).status_code == 401
    assert web.me(old) == 401
    assert web.me(new) == 200


def test_a_failed_sign_in_ends_nothing(web, user, client):
    old = Session(web.login(user))
    client.cookies.clear()
    res = client.post(
        "/auth/login",
        json={"email": user.email, "password": "wrong-password-1"},
        cookies=old.cookies,
    )
    assert res.status_code == 401
    assert web.me(old) == 200


def test_logging_out_twice_or_with_junk_is_still_204(web, user, client):
    session = Session(web.login(user))
    assert web.logout(session).status_code == 204
    assert web.logout(session).status_code == 204
    client.cookies.clear()
    assert client.post("/auth/logout").status_code == 204
    res = client.post("/auth/logout", cookies={REFRESH_COOKIE: "junk"})
    assert res.status_code == 204


def test_the_cookies_go_even_when_the_write_fails(web, user, monkeypatch):
    session = Session(web.login(user))

    def broken(*_):
        raise OperationalError("insert", {}, Exception("database is away"))

    monkeypatch.setattr(auth_module, "insert", broken)
    res = web.logout(session)
    assert res.status_code == 204
    gone = [c for c in res.headers.get_list("set-cookie") if "max-age=0" in c.lower()]
    assert any(c.startswith(f"{REFRESH_COOKIE}=") for c in gone)
    assert any(c.startswith(f"{FGP}=") for c in gone)


def test_a_session_from_before_the_change_stays_signed_in(web, user):
    """No `sid` in the token: accepted, and the first refresh gives it one."""
    old = Session(web.login(user))
    old.cookies[REFRESH_COOKIE] = auth_module.create_refresh_token(
        user.id, user.token_version
    )
    assert web.logout(old).status_code == 204  # nothing to end, nothing breaks
    renewed = Session(web.refresh(old))
    web.logout(renewed)
    assert web.me(renewed) == 401


def test_the_daily_cleanup_drops_only_what_can_no_longer_be_used(db):
    live, dead = uuid.uuid4(), uuid.uuid4()
    db.add(EndedSession(id=live, expires_at=utc_now() + timedelta(days=1)))
    db.add(EndedSession(id=dead, expires_at=utc_now() - timedelta(minutes=1)))
    db.commit()
    assert run_purge(db).ended_sessions_deleted == 1
    assert [row.id for row in db.query(EndedSession)] == [live]


def test_an_ended_session_is_remembered_as_long_as_its_last_token_lives(web, user, db):
    session = Session(web.login(user))
    before = utc_now()
    web.logout(session)
    row = db.query(EndedSession).one()
    days = auth_module.settings.refresh_token_expire_days
    assert row.expires_at >= before + timedelta(days=days)


def test_every_token_the_app_mints_names_its_session():
    # Reads source because the property is «every caller, a new one included»
    # (as tests/test_meh1641_stolen_token.py): a token with no sid would
    # outlive the logout.
    calls = [
        (f"{path.relative_to(APP)}:{node.lineno}", node)
        for path in sorted(APP.rglob("*.py"))
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
        if isinstance(node, ast.Call)
        and getattr(node.func, "attr", getattr(node.func, "id", None))
        in ("create_access_token", "create_refresh_token")
    ]
    # Control: the scan reached the one place the sign-in routes share.
    assert any(where.startswith("services/login_session.py") for where, _ in calls)
    unnamed = [
        where
        for where, node in calls
        if not any(
            k.arg == "session_id"
            and not (isinstance(k.value, ast.Constant) and k.value.value is None)
            for k in node.keywords
        )
    ]
    assert unnamed == []


# Routes that hand out a refresh cookie without ending the presented session,
# each with what makes that right.
KEEPS_THE_SESSION_BEFORE = {
    "refresh_token": "the same session goes on",
    "logout_all_devices": "token_version ends every session",
    "change_password": "token_version ends every session",
    "accept_owner_invite_existing": "token_version ends every session",
    "_use_verify_token": "signs in only a browser that holds no session; a new "
    "address (address_move.finish_move) ends every session with token_version and "
    "goes on with the presented one, only when it is this account's",
}


# What a route calls to hand out a session (both in routers/auth.py).
SESSION_MAKERS = {"_set_refresh_cookie", "issue_session"}


def test_every_sign_in_ends_the_session_before_it():
    # Reads source for the same reason: a new sign-in route must decide.
    undecided, seen = [], set()
    for path in sorted((APP / "routers").rglob("*.py")):
        functions = {
            node.name: {
                getattr(n, "id", getattr(n, "attr", None)) for n in ast.walk(node)
            }
            for node in ast.parse(path.read_text(encoding="utf-8")).body
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
        }
        for name, used in functions.items():
            if name in SESSION_MAKERS or not used & SESSION_MAKERS:
                continue
            seen.add(name)
            # The cookie may be set in a helper that the route runs.
            routes = {name} | {f for f, names in functions.items() if name in names}
            ends = any("end_presented_session" in functions[f] for f in routes)
            if not ends and name not in KEEPS_THE_SESSION_BEFORE:
                undecided.append(f"{path.name}:{name}")
    assert undecided == []
    # Control: a renamed maker would leave the scan with nothing to judge.
    assert {"login", "google_auth", "apple_auth", *KEEPS_THE_SESSION_BEFORE} <= seen
