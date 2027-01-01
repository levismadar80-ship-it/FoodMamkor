"""MEH-3004 — the site chat knows about group buys always, and about rescue
bags only while the pilot is on and open in at least one town."""

import json

import pytest
from app.config import settings
from app.routers import chat
from app.services import chat_shared
from app.services import unanswered_topics
from app.services.chat_site_knowledge import answers_section


def _pilot(monkeypatch, enabled, cities):
    monkeypatch.setattr(settings, "rescue_bags_enabled", enabled, raising=False)
    monkeypatch.setattr(settings, "rescue_bags_cities", cities, raising=False)


def test_group_buys_are_in_the_fixed_knowledge():
    prompt = chat_shared._base_system_prompt()
    assert "מה זו קבוצת רכישה?" in prompt
    assert "**איפה מוצאים קבוצות רכישה ואיך מצטרפים?**" in prompt
    assert "אין שום התחייבות" in prompt


def test_rescue_bags_never_in_the_fixed_knowledge():
    # The unconditional prompt must not carry the pilot (prod has it off).
    for written in (chat_shared.SYSTEM_PROMPT, answers_section()):
        assert "סלי הפתעה" not in written
        assert "סל הפתעה" not in written


def _assert_no_rescue(prompt):
    # MEH-3528: the prompt now also carries the page list and the business
    # tools, so "no rescue" is checked on the rescue text, not on equality.
    assert prompt.startswith(chat_shared.SYSTEM_PROMPT)
    assert "סל הפתעה" not in prompt
    assert "סלי הפתעה" not in prompt
    assert "/rescue" not in prompt


def test_pilot_off_no_rescue(monkeypatch):
    _pilot(monkeypatch, False, "חיפה")
    _assert_no_rescue(chat_shared._base_system_prompt())


def test_pilot_on_no_town_no_rescue(monkeypatch):
    _pilot(monkeypatch, True, "")
    _assert_no_rescue(chat_shared._base_system_prompt())


def test_pilot_on_one_town(monkeypatch):
    _pilot(monkeypatch, True, "חיפה")
    prompt = chat_shared._base_system_prompt()
    assert prompt.startswith(chat_shared.SYSTEM_PROMPT)
    assert "**מה זה סל הפתעה?**" in prompt
    assert "כרגע הם פועלים רק ב: חיפה." in prompt


def test_pilot_on_many_towns(monkeypatch):
    _pilot(monkeypatch, True, "חיפה, בנימינה")
    prompt = chat_shared._base_system_prompt()
    assert "כרגע הם פועלים רק ב: חיפה, בנימינה" in prompt  # canonical name may follow
    assert "{cities}" not in prompt


def test_router_answers_how_a_feature_works_without_a_lookup():
    text = chat.chat_intent_router.ROUTER_PROMPT
    assert "what a group buy is" in text


@pytest.mark.parametrize(
    "on, towns, offered",
    [(True, "חיפה", True), (True, "", False), (False, "חיפה", False)],
)
def test_bags_are_looked_up_only_where_the_feature_runs(
    monkeypatch, on, towns, offered
):
    _pilot(monkeypatch, on, towns)
    names = {t["name"] for t in chat.chat_public_tools.chat_model_tools()}
    assert ("search_rescue_bags" in names) is offered
    if offered:
        assert "סלי הפתעה" in chat.chat_intent_router._router_prompt([])
        return
    # Off: nothing the choice reads names the feature, and a guessed filter
    # is refused.
    assert "rescue" not in json.dumps(chat.chat_public_tools.chat_model_tools())
    assert "סלי הפתעה" not in chat.chat_intent_router._router_prompt([])
    with pytest.raises(chat.chat_public_tools.ChatToolError):
        chat.chat_public_tools.run_chat_tool(
            "search_businesses", {"offers": ["rescue_today"]}
        )


def _drive_chat(monkeypatch, live):
    import inspect
    from types import SimpleNamespace

    from app.schemas.schemas import ChatRequest
    from starlette.requests import Request

    calls = []

    class _Client:
        class messages:  # mirrors the SDK attribute name
            @staticmethod
            def create(**kwargs):
                calls.append(kwargs)
                return SimpleNamespace(
                    content=[SimpleNamespace(type="text", text="שלום")]
                )

    monkeypatch.setattr(chat_shared, "_get_client", lambda: _Client())
    monkeypatch.setattr(
        chat, "_live_data_context", lambda *a, **k: live and chat._LiveData(live, {})
    )
    request = Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/chat",
            "headers": [],
            "client": ("203.0.113.40", 40000),
            "query_string": b"",
        }
    )
    body = ChatRequest(messages=[{"role": "user", "content": "מה זה סל הפתעה?"}])
    inspect.unwrap(chat.chat)(request, body)
    # MEH-3384: system is a list of blocks; the tests read the joined text.
    return "\n\n".join(b["text"] for b in calls[0]["system"])


def test_endpoint_sends_rescue_paragraph_when_pilot_on(monkeypatch):
    _pilot(monkeypatch, True, "חיפה")
    system = _drive_chat(monkeypatch, None)
    assert "**מה זה סל הפתעה?**" in system


def test_endpoint_keeps_rescue_paragraph_on_the_live_data_path(monkeypatch):
    _pilot(monkeypatch, True, "חיפה")
    system = _drive_chat(monkeypatch, "LIVE-BLOCK")
    assert "**מה זה סל הפתעה?**" in system
    # MEH-4821: only the topic rule follows the live block.
    topics = unanswered_topics.site_prompt(bags=True)
    assert system.endswith(f"LIVE-BLOCK\n\n{topics}")


def test_endpoint_has_no_rescue_paragraph_when_pilot_off(monkeypatch):
    _pilot(monkeypatch, False, "חיפה")
    _assert_no_rescue(_drive_chat(monkeypatch, None))
