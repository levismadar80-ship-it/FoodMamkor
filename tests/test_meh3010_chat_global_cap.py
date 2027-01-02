"""MEH-3010 — a site-wide daily cap on /chat (not per IP), and the 500-char
visitor message limit enforced by the server, not only by the widget."""

import inspect
from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from starlette.requests import Request

from app.routers import chat
from app.services import chat_shared
from app.schemas.schemas import ChatMessage, ChatRequest


def _request(ip):
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/chat",
            "headers": [],
            "client": (ip, 40000),
            "query_string": b"",
        }
    )


def _client(calls):
    class _Client:
        class messages:  # mirrors the SDK attribute name
            @staticmethod
            def create(**kwargs):
                calls.append(kwargs)
                return SimpleNamespace(
                    content=[SimpleNamespace(type="text", text="שלום")]
                )

    return _Client()


def test_global_cap_is_shared_across_ips_and_skips_the_model(monkeypatch):
    calls = []
    monkeypatch.setattr(chat_shared, "_get_client", lambda: _client(calls))
    monkeypatch.setattr(chat, "_live_data_context", lambda *a, **k: None)
    monkeypatch.setattr(chat, "GLOBAL_DAILY_LIMIT", "2/day")
    handler = inspect.unwrap(chat.chat)
    body = ChatRequest(messages=[{"role": "user", "content": "היי"}])
    # Three different IPs: a per-IP limit would let all three through.
    replies = [handler(_request(f"198.51.100.{i}"), body).reply for i in (1, 2, 3)]
    assert replies[:2] == ["שלום", "שלום"]
    assert replies[2] == chat_shared.OFFLINE_REPLY
    assert len(calls) == 2  # the over-cap message never reached the model


def test_the_chat_leaves_a_part_of_the_day_to_the_owners_tools(monkeypatch):
    """MEH-4900: every message may take two calls, so the chat's own count of
    answers did not keep it from using the whole shared ceiling."""
    assert chat.CHAT_CALLS_PER_DAY < chat.ai_budget.DAILY_LIMITS["fast"]
    monkeypatch.setattr(chat, "CHAT_CALLS_PER_DAY", 2)
    assert [chat._chat_share_allowed() for _ in range(3)] == [True, True, False]
    # Past its share the chat answers without a call, and spends nothing shared.
    spent = []
    monkeypatch.setattr(chat.ai_budget, "allow", lambda tier: spent.append(tier) or True)
    body = ChatRequest(messages=[{"role": "user", "content": "היי"}])
    reply = inspect.unwrap(chat.chat)(_request("198.51.100.9"), body).reply
    assert (reply, spent) == (chat_shared.OFFLINE_REPLY, [])


def test_global_cap_fails_open_when_the_counter_breaks(monkeypatch):
    monkeypatch.setattr(chat, "GLOBAL_DAILY_LIMIT", "not a limit")
    assert chat._global_chat_allowed() is True


def test_user_message_500_ok_501_rejected():
    ChatMessage(role="user", content="א" * 500)
    with pytest.raises(ValidationError):
        ChatMessage(role="user", content="א" * 501)


def test_assistant_message_keeps_the_wider_limit():
    # Kept whole, not cut to the user limit: a validator that truncated the
    # assistant turn to 500 would not raise, so the length is the check.
    msg = ChatMessage(role="assistant", content="א" * 1500)
    assert len(msg.content) == 1500
    with pytest.raises(ValidationError):
        ChatMessage(role="assistant", content="א" * 2001)


def test_chat_endpoint_rejects_long_user_message(client):
    res = client.post(
        "/chat", json={"messages": [{"role": "user", "content": "א" * 501}]}
    )
    assert res.status_code == 422
