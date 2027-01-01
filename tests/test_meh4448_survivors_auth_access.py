"""MEH-4448 — kill the access-check mutants of app/auth.py that survived the
first full mutation run (8/12/2026, scripts/mutation/drive.py).

Every rejection of an access token is asserted whole: status, Hebrew detail
and the RFC 6750 challenge header. Before this file no test asserted, for
example, that a token whose `tv` is behind the user's token_version is
refused: `claims.get("tv") → None` survived. Each test names what it kills.
The codec spellings, the naive `iat`, the `algorithms=` default and the
fail-open debug line (dropped at the suite's INFO level) are
explained in backend/mutation-survivors.txt.
"""

import os
import time
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi import HTTPException
from joserfc import jwt as jose_jwt
from starlette.requests import Request
from starlette.responses import Response
from structlog.testing import capture_logs

from app import auth
from app.config import settings
from app.models import User
from conftest import make_user

INVALID = "אסימון לא תקין"


def _request(cookies: dict[str, str] | None = None) -> Request:
    cookie = "; ".join(f"{k}={v}" for k, v in (cookies or {}).items())
    headers = [(b"cookie", cookie.encode())] if cookie else []
    return Request({"type": "http", "method": "GET", "path": "/", "headers": headers})


def _refused(db, token, request=None) -> HTTPException:
    with pytest.raises(HTTPException) as e:
        auth.get_current_user(request or _request(), token, db)
    return e.value


def _assert_invalid(err: HTTPException, detail: str = INVALID) -> None:
    assert err.status_code == 401
    assert err.detail == detail
    assert err.headers == auth._INVALID_TOKEN_HEADERS


def _signed(claims: dict) -> str:
    return jose_jwt.encode({"alg": settings.algorithm}, claims, auth._jwt_key())


# ── get_current_user: each way out, whole ───────────────────────────────────


def test_no_token_is_401_with_the_realm_challenge(db):
    # Kills the "Not authenticated" detail mutants (None, dropped, case, XX).
    err = _refused(db, None)
    assert err.status_code == 401
    assert err.detail == "Not authenticated"
    assert err.headers == auth._NO_CREDENTIAL_HEADERS


def test_a_token_that_does_not_decode_is_401_invalid(db):
    # Kills the JoseError branch: status/detail/headers None, dropped, XX.
    _assert_invalid(_refused(db, "not.a.jwt"))


def test_a_signed_token_without_sub_is_401_invalid(db):
    # Kills the no-`sub` branch: status/detail/headers None, dropped, XX.
    _assert_invalid(_refused(db, _signed({"scope": "access"})))


def test_a_token_for_a_missing_user_is_401_user_not_found(db):
    # Kills «משתמש לא נמצא» None/dropped/XX and its status and header.
    token = auth.create_access_token(uuid4())
    _assert_invalid(_refused(db, token), "משתמש לא נמצא")


def test_a_blocked_user_is_403_blocked_with_no_challenge(db):
    # Kills «חשבון חסום» None/dropped/XX.
    user = make_user(db, is_blocked=True)
    err = _refused(db, auth.create_access_token(user.id))
    assert (err.status_code, err.detail, err.headers) == (403, "חשבון חסום", None)


def test_a_refresh_token_is_refused_as_an_access_token(db):
    # Kills _validate_access_scope detail None/dropped/XX.
    user = make_user(db)
    token = auth.create_refresh_token(user.id, user.token_version or 1)
    _assert_invalid(_refused(db, token))


def test_a_token_older_than_the_password_change_is_refused_whole(db):
    # Kills _check_password_change_invalidation headers None/dropped.
    user = make_user(db)
    token = auth.create_access_token(user.id, user.token_version or 1)
    user.password_changed_at = auth.utc_now() + timedelta(minutes=1)
    db.commit()
    _assert_invalid(_refused(db, token), auth.SESSION_INVALIDATED_BY_PASSWORD_CHANGE)


def test_a_token_behind_the_users_token_version_is_refused(db):
    # Kills `claims.get("tv")` → None / "TV" / "XXtvXX" (revocation ignored),
    # and status/detail None or dropped.
    user = make_user(db)
    token = auth.create_access_token(user.id, token_version=1)
    user.token_version = 2
    db.commit()
    _assert_invalid(_refused(db, token))


def test_a_token_bound_to_a_fingerprint_needs_the_cookie(db):
    # Kills _check_fingerprint headers None/dropped (the 401 itself is held
    # by older tests).
    user = make_user(db)
    token = auth.create_access_token(
        user.id, user.token_version or 1, auth.hash_fingerprint("fgp-value")
    )
    _assert_invalid(_refused(db, token))
    ok = auth.get_current_user(_request({"__Secure-Fgp": "fgp-value"}), token, db)
    assert ok.id == user.id


# ── create_access_token: the claims the checks read ─────────────────────────


def test_an_access_token_carries_tv_and_the_access_scope():
    # Kills "tv" → "TV"/"XXtvXX" and "scope" → "SCOPE"/"XXscopeXX" in the
    # payload: the checks above read exactly these keys.
    claims = jose_jwt.decode(
        auth.create_access_token(uuid4(), token_version=7), auth._jwt_key()
    ).claims
    assert claims["tv"] == 7
    assert claims["scope"] == "access"


# ── last_active_at: the throttle edge and the write ─────────────────────────


def _fresh(db, user) -> User:
    db.expire_all()
    return db.get(User, user.id)


def test_last_active_is_written_when_never_set(db, monkeypatch):
    # Kills `now = None` and `last_active_at = None`.
    now = auth.utc_now().replace(microsecond=0)
    monkeypatch.setattr(auth, "utc_now", lambda: now)
    user = make_user(db)
    user.last_active_at = None
    db.commit()
    auth._maybe_bump_last_active(db, user)
    assert _fresh(db, user).last_active_at == now


def test_last_active_is_written_once_the_throttle_has_passed_exactly(db, monkeypatch):
    # Kills `< throttle → <= throttle`.
    now = auth.utc_now().replace(microsecond=0)
    monkeypatch.setattr(auth, "utc_now", lambda: now)
    user = make_user(db)
    user.last_active_at = now - auth._LAST_ACTIVE_THROTTLE
    db.commit()
    auth._maybe_bump_last_active(db, user)
    assert _fresh(db, user).last_active_at == now


def test_last_active_is_not_written_inside_the_throttle(db, monkeypatch):
    # Kills `last = None` (every request would write).
    now = auth.utc_now().replace(microsecond=0)
    monkeypatch.setattr(auth, "utc_now", lambda: now)
    user = make_user(db)
    recent = now - timedelta(minutes=1)
    user.last_active_at = recent
    db.commit()
    auth._maybe_bump_last_active(db, user)
    assert _fresh(db, user).last_active_at == recent


def test_a_signed_in_request_commits_last_active(db):
    # Kills `_maybe_bump_last_active(db, user) → (None, user)`: the write
    # then fails, is swallowed, and nothing reaches the database.
    user = make_user(db)
    user.last_active_at = None
    db.commit()
    auth.get_current_user(
        _request(), auth.create_access_token(user.id, user.token_version or 1), db
    )
    assert _fresh(db, user).last_active_at is not None


class _DeadSession:
    """A session whose commit fails; `rollback` says what the rollback does."""

    def __init__(self, rollback_error: Exception | None = None):
        self.rollback_error = rollback_error
        self.rolled_back = 0

    def commit(self):
        raise RuntimeError("commit failed")

    def rollback(self):
        self.rolled_back += 1
        if self.rollback_error:
            raise self.rollback_error


def test_a_failed_last_active_write_rolls_the_session_back(db):
    # Kills `rollback_or_log(db, …) → (None, …)`: the request would go on with
    # a session that refuses every query.
    user = make_user(db)
    user.last_active_at = None
    dead = _DeadSession()
    auth._maybe_bump_last_active(dead, user)
    assert dead.rolled_back == 1


def test_a_failed_rollback_says_it_was_last_active(db, caplog):
    # Kills the None/case/XX of the place name in the log line.
    user = make_user(db)
    user.last_active_at = None
    auth._maybe_bump_last_active(_DeadSession(RuntimeError("gone")), user)
    assert "rollback failed [last_active_at]" in caplog.messages


# ── _bcrypt_secret: the NUL refusal, by its message ─────────────────────────


def test_a_nul_byte_is_refused_with_the_bcrypt_message():
    # Kills the message None/case/XX and `b"\\x00" → b"XX\\x00XX"` (bcrypt's
    # own error then has another message).
    with pytest.raises(ValueError) as e:
        auth._bcrypt_secret("ab\x00cd")
    assert str(e.value) == "bcrypt does not allow NULL bytes in password"


# ── the security log lines: what an alert or a reader of the logs keys on ───


def test_a_fingerprint_mismatch_logs_the_sidejacking_warning(db):
    # Kills the warning text (None, case, XX), `extra=` None/dropped, its keys
    # and `claims.get("sub")` / `cookie_fp is not None` mutants: the warning
    # is the only trace of a stolen token being replayed.
    user = make_user(db)
    token = auth.create_access_token(
        user.id, user.token_version or 1, auth.hash_fingerprint("fgp-value")
    )
    for cookies, has_cookie in (({}, False), ({"__Secure-Fgp": "other"}, True)):
        with capture_logs() as logs:
            _refused(db, token, _request(cookies))
        warnings = [e for e in logs if e["log_level"] == "warning"]
        assert warnings == [
            {
                "event": "[auth] fingerprint mismatch — possible token sidejacking",
                "log_level": "warning",
                "extra": {"user_id": str(user.id), "has_cookie": has_cookie},
            }
        ]


def test_a_failed_last_active_write_is_logged_with_the_user_and_trace(db, monkeypatch):
    # Kills the warning text, `user_id=` None/dropped/str(None) and
    # `exc_info=True` → None/False/dropped.
    user = make_user(db)
    user.last_active_at = None

    def boom():
        raise RuntimeError("db down")

    monkeypatch.setattr(db, "commit", boom)
    with capture_logs() as logs:
        auth._maybe_bump_last_active(db, user)
    assert {
        "event": "[auth] last_active_at update failed",
        "log_level": "warning",
        "user_id": str(user.id),
        "exc_info": True,
    } in logs


# ── create_access_token: exp is UTC whatever the server's zone ──────────────


def test_the_expiry_is_fifteen_minutes_from_now_in_a_non_utc_zone(monkeypatch):
    # Kills `datetime.now(timezone.utc) → now(None)` for exp: joserfc turns a
    # datetime into seconds with utctimetuple(), which leaves a naive local
    # time as is, so in Israel the token would live 2-3 h longer.
    old_tz = os.environ.get("TZ")
    monkeypatch.setenv("TZ", "Asia/Jerusalem")
    time.tzset()
    try:
        before = int(time.time())
        claims = jose_jwt.decode(
            auth.create_access_token(uuid4()), auth._jwt_key()
        ).claims
    finally:
        if old_tz is None:
            monkeypatch.delenv("TZ")
        else:
            monkeypatch.setenv("TZ", old_tz)
        time.tzset()
    ttl = settings.access_token_expire_minutes * 60
    assert before + ttl - 5 <= claims["exp"] <= before + ttl + 5


# ── the refresh cookie (MEH-4467) ───────────────────────────────────────────


def _cookies_set(response: Response) -> dict[str, str]:
    lines = [v.decode() for k, v in response.raw_headers if k == b"set-cookie"]
    return {line.split("=", 1)[0]: line for line in lines}


def _refresh_request(**cookies: str) -> Request:
    pairs = "; ".join(f"{k}={v}" for k, v in cookies.items())
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/auth/refresh",
            "headers": [(b"cookie", pairs.encode())],
        }
    )


FLAGS = ("HttpOnly", "Path=/api/auth", "SameSite=lax", "Secure")


def test_the_refresh_cookie_is_written_whole_and_replaces_the_old_name():
    # Kills every dropped or changed argument of set_cookie / delete_cookie.
    response = Response()
    auth.set_refresh_cookie(response, "the-token")
    cookies = _cookies_set(response)
    assert set(cookies) == {"__Secure-Refresh", "refresh_token"}
    new, old = cookies["__Secure-Refresh"], cookies["refresh_token"]
    assert new.startswith("__Secure-Refresh=the-token;")
    assert f"Max-Age={settings.refresh_token_expire_days * 86400};" in new
    assert "Max-Age=0;" in old
    for flag in FLAGS:
        assert flag in new.split("; "), flag
        assert flag in old.split("; "), flag


def test_deleting_the_refresh_cookie_deletes_both_names():
    response = Response()
    auth.delete_refresh_cookie(response)
    cookies = _cookies_set(response)
    assert set(cookies) == {"__Secure-Refresh", "refresh_token"}
    for line in cookies.values():
        assert "Max-Age=0;" in line
        for flag in FLAGS:
            assert flag in line.split("; "), flag


def test_reading_the_refresh_cookie_prefers_the_new_name():
    both = {"__Secure-Refresh": "new", "refresh_token": "old"}
    assert auth.read_refresh_cookie(_refresh_request(**both)) == "new"
    assert auth.read_refresh_cookie(_refresh_request(refresh_token="old")) == "old"
    assert auth.read_refresh_cookie(_refresh_request(other="x")) is None
