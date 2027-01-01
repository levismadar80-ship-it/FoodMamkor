"""app.auth.account_under_lock is the one owner of «lock my account and read it
again» (MEH-4467). Five routes had their own copy, and three of them (and the app approval) answered
500 when the account was deleted between the sign-in and the lock."""

import re
from types import SimpleNamespace
from pathlib import Path

import pytest
from app.auth import account_under_lock
from app.models import User
from app.services import oauth_server
from fastapi import HTTPException

from tests.conftest import make_user

APP = Path(__file__).resolve().parent.parent / "backend" / "app"
_COPY = re.compile(
    r"query\(User\)\s*\.filter\(User\.id == \w+\.id\)\s*"
    r"\.with_for_update\(\)\s*\.populate_existing\(\)"
)


def test_the_locked_row_is_what_the_database_holds_now(db):
    user = make_user(db)
    assert user.role == "consumer"
    db.query(User).filter(User.id == user.id).update(
        {"role": "producer"}, synchronize_session=False
    )
    assert user.role == "consumer"  # the stale copy a route would decide on
    assert account_under_lock(db, user).role == "producer"


def test_an_account_deleted_before_the_lock_is_signed_out(db):
    user = make_user(db)
    db.query(User).filter(User.id == user.id).delete(synchronize_session=False)
    with pytest.raises(HTTPException) as refused:
        account_under_lock(db, user)
    assert refused.value.status_code == 401


def test_approving_an_app_from_a_deleted_account_is_signed_out(db):
    user = make_user(db)
    db.query(User).filter(User.id == user.id).delete(synchronize_session=False)
    with pytest.raises(HTTPException) as refused:
        oauth_server.approve(db, user, SimpleNamespace(audience="customer"))
    assert refused.value.status_code == 401


def test_a_session_revoked_during_an_approval_leaves_no_live_connection(
    db, monkeypatch
):
    """The approval waited for the lock while the owner signed out everywhere:
    the connection keeps the version the session had, so it is refused."""
    user = make_user(db)
    had = user.token_version or 0
    db.query(User).filter(User.id == user.id).update(
        {"token_version": had + 1}, synchronize_session=False
    )
    stamped = []
    monkeypatch.setattr(
        oauth_server,
        "_approve_customer",
        lambda _db, account, _req: stamped.append(account.token_version or 0),
    )
    oauth_server.approve(db, user, SimpleNamespace(audience="customer"))
    assert stamped == [had]


def test_nothing_else_locks_an_account_by_itself():
    copies = {
        str(path.relative_to(APP)): n
        for path in sorted(APP.rglob("*.py"))
        if (n := len(_COPY.findall(path.read_text(encoding="utf-8"))))
    }
    assert copies == {"auth.py": 1}, "use app.auth.account_under_lock"
