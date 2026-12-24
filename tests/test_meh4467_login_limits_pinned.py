"""The login limits in .claude/rules/security.md «Invariants» stay as written.

Every other token test reads these numbers from the settings, so raising one
passed the whole suite: the test moved with it. These pin the values, and that
get_current_user still makes each of the four checks. Changing one on purpose
means changing this file in the same PR, which a reviewer sees (MEH-4467).
"""

import pytest

from app import auth
from app.config import Settings
from tests.conftest import auth_header, make_user


@pytest.mark.parametrize(
    "name, expected",
    [
        ("algorithm", "HS256"),
        ("access_token_expire_minutes", 15),
        ("refresh_token_expire_days", 14),
    ],
)
def test_login_limit_default(name, expected):
    assert Settings.model_fields[name].default == expected


@pytest.mark.parametrize(
    "check",
    [
        "_validate_access_scope",
        "_check_password_change_invalidation",
        "_check_token_version",
        "_check_fingerprint",
    ],
)
def test_every_signed_in_request_runs_the_check(check, client, db, monkeypatch):
    """The check is made to refuse; a request that skips it would answer 200."""

    def refuse(*_args, **_kwargs):
        raise auth._invalid_token()

    headers = auth_header(make_user(db))
    assert client.get("/auth/me", headers=headers).status_code == 200
    monkeypatch.setattr(auth, check, refuse)
    assert client.get("/auth/me", headers=headers).status_code == 401
