"""MEH-4467 — the robot check runs before the database and before the AI budget.

A check that ran later would still answer 403, but a robot with no token could
then drain the site-wide daily budget and switch the chat or the menu reader
off for everyone. So each route here gets a valid body, no token, a database
that breaks on touch and a budget that records every spend. No real database.
"""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.database import get_db
from app.main import app
from app.rate_limit import limiter
from app.services import ai_budget
from tests.test_meh4454_route_access_map import read_bot_answers

ID = "/" + str(uuid4()) + "/"
VISITOR = {"name": "דנה לוי", "phone": "0501234567", "email": "dana@example.com"}
PNG = ("a.png", b"\x89PNG\r\n\x1a\n" + b"0" * 64, "image/png")

REQUESTS = {
    "POST /events/{event_id}/registrations": {"json": VISITOR},
    "POST /experiences/{experience_id}/registrations": {"json": VISITOR},
    "POST /category-requests": {"json": {"requested_name": "דבש ומוצריו"}},
    "POST /chat": {"json": {"messages": [{"role": "user", "content": "שלום"}]}},
    "POST /pricing/ai-fill": {"json": {"text": "עוגה ב-100 שקל"}},
    "POST /pricing/ai-fill-image": {"files": {"file": PNG}},
    "POST /producer-access-request": {"json": VISITOR},
    "POST /producer-identity-check": {"json": {"phone": "0501234567"}},
    "POST /producers/{producer_id}/delivery-waitlist": {
        "json": {"email": "dana@example.com", "city": "חיפה"}
    },
    "POST /producers/{producer_id}/ownership-request": {"json": VISITOR},
    "POST /producers/{producer_id}/report": {
        "json": {"reason": "המוצר הגיע מקולקל", "category": "food_safety"}
    },
    "POST /reports/producer-info": {
        "json": {"producer_slug": "bakery", "message": "הטלפון שגוי"}
    },
    "POST /reports/review": {
        "json": {"producer_slug": "bakery", "review_id": str(uuid4()), "reason": "fake"}
    },
    "POST /upload/request-photo": {"files": {"file": PNG}},
    "POST /register/producer/import/read": {
        "files": {"files": PNG},
        "data": {"owner_confirmed": "true"},
    },
    "POST /register/producer/import/scan": {
        "json": {"url": "https://example.com", "owner_confirmed": True}
    },
}
# Checked with a real database in tests/test_meh4467_human_check.py.
TESTED_THERE = {
    "POST /auth/forgot-password",
    "POST /auth/register",
    "POST /auth/register/producer",
    "POST /business-suggestions",
    "POST /contact",
    "POST /newsletter",
    "POST /product-orders/phone-code",
}


class TouchedTheDatabase(Exception):
    pass


class NoDatabase:
    def __getattr__(self, name):
        raise TouchedTheDatabase(name)


@pytest.fixture
def spent(monkeypatch):
    """What reached the AI budget. `allow` says no, so no model is called."""
    calls: list[str] = []
    monkeypatch.setattr(ai_budget, "allow", lambda tier: calls.append(tier))
    monkeypatch.setattr(ai_budget, "allow_share", lambda name, cap: calls.append(name))
    monkeypatch.setattr(
        "app.routers.chat._global_chat_allowed", lambda: calls.append("chat")
    )
    monkeypatch.setattr("app.services.chat_shared._get_client", lambda: object())
    return calls


@pytest.fixture
def visitor():
    limiter.reset()
    app.dependency_overrides[get_db] = NoDatabase
    yield TestClient(app, raise_server_exceptions=False)
    app.dependency_overrides.pop(get_db, None)


def _send(visitor, route):
    path = route.split(" ", 1)[1]
    for name in ("{event_id}", "{experience_id}", "{producer_id}"):
        path = path.replace(f"/{name}/", ID)
    return visitor.post(path, **REQUESTS[route])


def test_every_checked_route_is_tested():
    checked = {r for r, a in read_bot_answers().items() if a == "bots checked"}
    assert checked == set(REQUESTS) | TESTED_THERE


@pytest.mark.parametrize("route", REQUESTS)
def test_a_robot_is_refused_before_anything_is_spent(
    visitor, spent, monkeypatch, route
):
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "secret-for-tests")
    res = _send(visitor, route)
    assert res.status_code == 403, res.text
    assert res.json()["detail"]["code"] == "human_check_failed"
    assert spent == []


def test_the_instrument_sees_a_spend_and_a_database_read(visitor, spent, monkeypatch):
    """Control: with the check off, the same requests do go further."""
    monkeypatch.delenv("TURNSTILE_SECRET_KEY", raising=False)
    assert _send(visitor, "POST /chat").status_code == 200
    assert spent == ["chat"]
    assert _send(visitor, "POST /reports/producer-info").status_code == 500
