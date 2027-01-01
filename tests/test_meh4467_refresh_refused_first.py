"""A renewal of the sign-in that is refused (429, or 503 from a full server) is
refused before it runs: no cookie is replaced, so asking again is safe. The
browser tests rely on it (frontend/e2e/login-retry.ts)."""

import secrets

import anyio
import httpx
import pytest

from app.auth import REFRESH_COOKIE
from app.db_bulkhead import DbBulkheadMiddleware
from app.main import app
from app.routers import auth as auth_router
from app.services import login_session
from tests.conftest import make_user

PASSWORD = secrets.token_urlsafe(12)


@pytest.fixture
def cookies(client, db):
    user = make_user(db, password=PASSWORD)
    res = client.post("/auth/login", json={"email": user.email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    kept = {n: res.cookies[n] for n in (REFRESH_COOKIE, "__Secure-Fgp")}
    client.cookies.clear()
    return kept


@pytest.fixture
def renewals(monkeypatch):
    """Counts how many times a session was really renewed."""
    done = []
    real = login_session.issue_session

    def counted(*args, **kwargs):
        done.append(1)
        return real(*args, **kwargs)

    monkeypatch.setattr(login_session, "issue_session", counted)
    return done


def _refresh(client, cookies):
    client.cookies.clear()
    return client.post("/auth/refresh", cookies=cookies)


def test_the_minute_limit_refuses_before_the_renewal(client, cookies, renewals):
    answers = [_refresh(client, cookies) for _ in range(31)]
    assert [r.status_code for r in answers] == [200] * 30 + [429]
    assert len(renewals) == 30
    assert "set-cookie" not in answers[-1].headers
    assert answers[-1].headers["retry-after"]


def test_a_full_server_refuses_before_the_renewal(client, cookies, renewals):
    gated = DbBulkheadMiddleware(app, limit=1, wait_seconds=0.01)

    async def ask():
        await gated.semaphore.acquire()  # the only place is taken
        transport = httpx.ASGITransport(app=gated)
        async with httpx.AsyncClient(
            transport=transport, base_url="https://testserver", cookies=cookies
        ) as http:
            return await http.post("/auth/refresh")

    refused = anyio.run(ask)
    assert refused.status_code == 503
    assert refused.headers["retry-after"]
    assert "set-cookie" not in refused.headers
    assert renewals == []
    # Control: the same cookies are still good, and the counter does count.
    assert _refresh(client, cookies).status_code == 200
    assert renewals == [1]
