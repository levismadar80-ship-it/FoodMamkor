"""MEH-4448 — kill the auth.py mutants that survived once the mutation harness
ran for real (8/12/2026). Each test names what it kills. The equivalent ones
are explained in backend/mutation-survivors.txt: the "ASCII" codec name, a
naive `datetime.now()` on a UTC server, and `algorithms=` left to joserfc's
default (which already allows only HS256).
"""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import BackgroundTasks, HTTPException
from joserfc import jwt as jose_jwt
from starlette.requests import Request

from app import auth
from app.config import settings
from conftest import make_user


def _request(cookies: dict[str, str] | None = None, method: str = "GET") -> Request:
    cookie = "; ".join(f"{k}={v}" for k, v in (cookies or {}).items())
    headers = [(b"cookie", cookie.encode())] if cookie else []
    return Request({"type": "http", "method": method, "path": "/", "headers": headers})


# ── verify_password: a NUL byte is "no match", never a 500 or a match ──────


def test_verify_password_with_a_nul_byte_is_false_not_true_or_an_error():
    # Kills `return False → return True` (a NUL would log anyone in) and the
    # mutant that no longer spots the NUL (bcrypt then raises ValueError).
    hashed = auth.hash_password("Zx7Yp9Mq2Lr4")
    assert auth.verify_password("Zx7Yp9Mq2Lr4\x00", hashed) is False
    assert auth.verify_password("\x00", hashed) is False
    assert auth.verify_password("Zx7Yp9Mq2Lr4", hashed) is True


# ── lapsed claim link: the window's last second still counts ────────────────


def test_lapsed_claim_link_at_exactly_the_window_edge_is_accepted(monkeypatch):
    # Kills `exp < oldest → exp <= oldest`: a link whose exp is exactly
    # 90 days ago is inside the window.
    frozen = datetime(2026, 12, 8, 12, 0, tzinfo=timezone.utc)

    class _Frozen(datetime):
        @classmethod
        def now(cls, tz=None):
            return frozen if tz else frozen.replace(tzinfo=None)

    monkeypatch.setattr(auth, "datetime", _Frozen)
    pid = uuid4()
    edge = frozen - timedelta(days=auth.PRODUCER_CLAIM_RENEW_GRACE_DAYS)
    token = jose_jwt.encode(
        {"alg": settings.algorithm},
        {
            "producer_id": str(pid),
            "exp": int(edge.timestamp()),
            "scope": "producer_claim",
        },
        auth._jwt_key(),
    )
    assert auth.decode_lapsed_producer_claim_token(token) == pid
    late = jose_jwt.encode(
        {"alg": settings.algorithm},
        {
            "producer_id": str(pid),
            "exp": int(edge.timestamp()) - 1,
            "scope": "producer_claim",
        },
        auth._jwt_key(),
    )
    assert auth.decode_lapsed_producer_claim_token(late) is None


# ── fingerprint: 50 random bytes ────────────────────────────────────────────


def test_fingerprint_is_100_hex_characters():
    # Kills token_hex(50) → token_hex(None) (64 chars) and → token_hex(51).
    fp = auth.generate_fingerprint()
    assert len(fp) == 100
    int(fp, 16)


# ── optional and lenient auth pass the request and the tasks through ────────


def _fingerprinted_token(user):
    fp = auth.generate_fingerprint()
    token = auth.create_access_token(
        user.id,
        token_version=user.token_version or 1,
        fingerprint_hash=auth.hash_fingerprint(fp),
    )
    return token, fp


def test_optional_auth_checks_the_fingerprint_cookie_of_this_request(db):
    # Kills `request=request → request=None`: with a fingerprinted token the
    # cookie must be read from the real request (None would crash or skip it).
    user = make_user(db)
    token, fp = _fingerprinted_token(user)
    got = auth.get_current_user_optional(
        request=_request({"__Secure-Fgp": fp}),
        token=token,
        db=db,
        background_tasks=None,
    )
    assert got is not None and got.id == user.id
    with pytest.raises(HTTPException) as e:
        auth.get_current_user_optional(
            request=_request({"__Secure-Fgp": "someone-else"}), token=token, db=db
        )
    assert e.value.status_code == 401


def test_optional_auth_passes_the_background_tasks_on(db, monkeypatch):
    # Kills `background_tasks=background_tasks → None` (or dropped): an admin
    # request through optional auth must still be audited.
    calls = []
    monkeypatch.setattr(
        auth.admin_audit, "schedule", lambda req, bt, user: calls.append(bt)
    )
    admin = make_user(db, role="admin")
    token, fp = _fingerprinted_token(admin)
    tasks = BackgroundTasks()
    auth.get_current_user_optional(
        request=_request({"__Secure-Fgp": fp}, method="POST"),
        token=token,
        db=db,
        background_tasks=tasks,
    )
    assert calls == [tasks]


def test_lenient_auth_checks_the_fingerprint_cookie_of_this_request(db):
    # Kills `request=request → request=None` in get_current_user_lenient.
    user = make_user(db)
    token, fp = _fingerprinted_token(user)
    got = auth.get_current_user_lenient(
        request=_request({"__Secure-Fgp": fp}), token=token, db=db
    )
    assert got is not None and got.id == user.id


# ── require_verified_email: a 403 with the coded detail ─────────────────────


def test_require_verified_email_refuses_with_403_and_the_coded_detail():
    # Kills status_code=None / detail=None and either argument dropped.
    with pytest.raises(HTTPException) as e:
        auth.require_verified_email(SimpleNamespace(email_verified=False))
    assert e.value.status_code == 403
    assert e.value.detail == auth._EMAIL_UNVERIFIED_DETAIL
    ok = SimpleNamespace(email_verified=True)
    assert auth.require_verified_email(ok) is ok


def test_require_admin_refuses_with_its_reason():
    # Kills the mutants of the 403 detail (None, removed, re-cased).
    with pytest.raises(HTTPException) as exc:
        auth.require_admin(SimpleNamespace(role="producer"))
    assert exc.value.status_code == 403
    assert exc.value.detail == "Admin access required"


# ── a password over bcrypt's 72 bytes (MEH-4467) ────────────────────────────


def test_a_long_password_is_stored_with_its_mark_and_checked_to_the_end():
    # Kills the mutants of LONG_PASSWORD_PREFIX, of the branch that reads it,
    # and `_long_secret(None)`: the last character has to matter.
    long = "Zx7Yp9Mq2Lr4" * 7  # 84 bytes
    hashed = auth.hash_password(long)
    assert hashed.startswith("long-v1:$2b$12$")
    assert auth.verify_password(long, hashed) is True
    assert auth.verify_password(long[:-1] + "!", hashed) is False
    assert auth.verify_password(long[:72], hashed) is False


def test_the_long_form_starts_after_72_bytes_not_at_them():
    # Kills `> BCRYPT_MAX_BYTES → >=` and any other edge. Hebrew is 2 bytes.
    assert not auth.hash_password("a" * 72).startswith("long-v1:")
    assert auth.hash_password("a" * 73).startswith("long-v1:")
    assert not auth.hash_password("א" * 36).startswith("long-v1:")
    assert auth.hash_password("א" * 37).startswith("long-v1:")


def test_the_digest_under_a_long_password_never_changes():
    # A stored hash is only as good as this value staying the same: a change to
    # the salt text, the digest or the encoding locks out everyone with a long
    # password. The expected value is written out, not computed by the code.
    assert (
        auth._long_secret("a" * 73) == b"BnZaCxAfzEc5xPN9bxnX0gMD1vVcuyIltmcnB4+O4bc="
    )


# ── when the sign-in began (MEH-4865) ───────────────────────────────────────


def test_the_time_of_the_sign_in_goes_from_the_token_to_the_request(db):
    # Kills the mutants of the claim's name in both tokens, of the line in
    # get_current_user that reads it, and of signed_in_at. The value is a day
    # old, so a token that starts counting now is caught too.
    user = make_user(db)
    began = int(datetime.now(timezone.utc).timestamp()) - 24 * 3600
    refresh = auth.create_refresh_token(user.id, user.token_version, auth_time=began)
    assert auth.decode_refresh_token(refresh)["auth_time"] == began

    request = _request()
    assert auth.signed_in_at(request) is None  # before anyone is recognised
    access = auth.create_access_token(user.id, user.token_version, auth_time=began)
    assert auth.get_current_user(request=request, token=access, db=db).id == user.id
    assert auth.signed_in_at(request) == began
