"""Refs MEH-2109 (07/12/2026): counting AI assistants that call the MCP servers.

12/12/2026: the card counted every POST (14,392 in 5 days) and our own uptime
journey as Other. It now shows tool calls by AI assistants only ("call" rows)
and says how many it left out.

Behaviour only: real JSON-RPC calls to POST /mcp, then the counts read back
from `agent_usage_daily` and from GET /admin/analytics (the admin card
«סוכני AI באתר»).
"""

from datetime import timedelta

import pytest

import app.services.agent_usage as agent_usage_module
from app.models import AgentUsageDaily
from app.services.agent_usage import OTHER, OURS, agent_family, summary
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_user


@pytest.fixture(autouse=True)
def _fresh_buffer():
    """Counts other tests' MCP calls left in memory are not this test's."""
    agent_usage_module._pending.clear()
    yield
    agent_usage_module._pending.clear()


def _post(client, method, params=None, user_agent="Claude-User/1.0", path="/mcp"):
    body = {"jsonrpc": "2.0", "id": 1, "method": method}
    if params is not None:
        body["params"] = params
    resp = client.post(path, json=body, headers={"user-agent": user_agent})
    assert resp.status_code == 200, resp.text
    return resp.json()


def _rows(db):
    agent_usage_module.flush_if_due(force=True)
    db.expire_all()
    return {
        (r.server, r.kind, r.name): r.calls
        for r in db.query(AgentUsageDaily).filter(AgentUsageDaily.day == israel_today())
    }


def test_user_agents_fold_into_a_fixed_family():
    cases = {
        "Claude-User (claude-code/2.1)": "Claude",
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot": "ChatGPT",
        "Perplexity-User/1.0": "Perplexity",
        "python-httpx/0.28.1": "Script",
        "curl/8.5.0": "Script",
        "": OTHER,
        None: OTHER,
        "Mozilla/5.0 (Windows NT 10.0) Firefox/133.0": OTHER,
        # Our own uptime journey (scripts/checks/mcp_journey.py) and smoke run.
        "mehamakor-mcp-journey/1.0 (+https://mehamakor.co.il)": OURS,
        "mehamakor-smoke/1.0": OURS,
    }
    assert {ua: agent_family(ua) for ua in cases} == cases


def test_the_team_connector_mark_makes_a_claude_call_ours():
    assert agent_family("Claude-User/1.0", "via=mehamakor") == OURS
    assert agent_family("Claude-User/1.0", "") == "Claude"


def test_each_post_counts_the_assistant_and_each_tool_call_counts_the_tool(client, db):
    _post(client, "tools/list")
    _post(client, "tools/call", {"name": "list_categories", "arguments": {}})
    _post(client, "tools/list", user_agent="ChatGPT-User/1.0")
    assert _rows(db) == {
        ("mehamakor", "client", "Claude"): 2,
        ("mehamakor", "client", "ChatGPT"): 1,
        ("mehamakor", "tool", "list_categories"): 1,
        ("mehamakor", "call", "Claude:list_categories"): 1,
    }


def test_a_handshake_is_a_connection_not_a_call(client, db):
    _post(
        client,
        "initialize",
        {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}},
    )
    rows = _rows(db)
    assert rows[("mehamakor", "connect", "Claude")] == 1
    assert not [key for key in rows if key[1] == "call"]


def test_our_own_journey_is_counted_as_ours(client, db):
    ua = "mehamakor-mcp-journey/1.0 (+https://mehamakor.co.il)"
    _post(client, "tools/call", {"name": "list_categories", "arguments": {}}, user_agent=ua)
    _post(client, "tools/call", {"name": "list_categories", "arguments": {}}, path="/mcp?via=mehamakor")
    rows = _rows(db)
    assert rows[("mehamakor", "call", "Mehamakor:list_categories")] == 2
    assert ("mehamakor", "call", "Claude:list_categories") not in rows


def test_an_unknown_tool_is_not_stored_as_a_name(client, db):
    reply = _post(client, "tools/call", {"name": "x" * 200, "arguments": {}})
    assert "error" in reply or reply["result"].get("isError")
    rows = _rows(db)
    assert rows == {("mehamakor", "client", "Claude"): 1}


def test_a_broken_writer_never_breaks_the_call_and_keeps_the_counts(client, db, monkeypatch):
    def broken():
        raise RuntimeError("db down")

    monkeypatch.setattr(agent_usage_module, "_writer_engine", broken)
    monkeypatch.setattr(agent_usage_module, "FLUSH_SECONDS", 0.0)
    reply = _post(client, "tools/call", {"name": "list_categories", "arguments": {}})
    assert reply["result"]["isError"] is False
    expected = {
        ("mehamakor", "client", "Claude"): 1,
        ("mehamakor", "tool", "list_categories"): 1,
        ("mehamakor", "call", "Claude:list_categories"): 1,
    }
    assert dict(agent_usage_module._pending) == expected
    monkeypatch.undo()
    assert _rows(db) == expected


def test_a_call_writes_nothing_until_the_flush_is_due(client, db, monkeypatch):
    # The fix for the rule-5a finding: no second DB connection inside a call.
    monkeypatch.setattr(agent_usage_module, "FLUSH_SECONDS", 3600.0)
    monkeypatch.setattr(agent_usage_module, "_last_flush", agent_usage_module.time.monotonic())
    _post(client, "tools/call", {"name": "list_categories", "arguments": {}})
    db.expire_all()
    assert db.query(AgentUsageDaily).count() == 0
    assert sum(agent_usage_module._pending.values()) == 3


def test_a_due_flush_after_the_call_writes_the_counts(client, db, monkeypatch):
    monkeypatch.setattr(agent_usage_module, "FLUSH_SECONDS", 0.0)
    _post(client, "tools/list")
    db.expire_all()
    assert db.query(AgentUsageDaily).count() == 1
    assert not agent_usage_module._pending


def test_admin_analytics_shows_assistant_questions_of_the_last_30_days(client, db):
    today = israel_today()

    def row(day, kind, name, calls):
        return AgentUsageDaily(day=day, server="mehamakor", kind=kind, name=name, calls=calls)

    db.add_all(
        [
            # Protocol traffic and the old per-POST rows are not questions.
            row(today, "client", "Claude", 500),
            row(today, "tool", "search_businesses", 40),
            row(today, "connect", "Claude", 3),
            row(today, "connect", "Mehamakor", 50),
            row(today, "call", "Claude:search_businesses", 4),
            row(today, "call", "Claude:get_business", 1),
            row(today - timedelta(days=29), "call", "ChatGPT:search_businesses", 2),
            row(today - timedelta(days=30), "call", "Gemini:search_businesses", 9),
            # Our uptime journey and a script: left out, and counted apart.
            row(today, "call", "Mehamakor:quote_order", 48),
            row(today, "call", "Script:search_businesses", 6),
            row(today, "call", "Other:get_business", 1),
            # The admin server is the team's own work, even through Claude.
            AgentUsageDaily(day=today, server="mehamakor-admin", kind="call", name="Claude:get_admin_stats", calls=10),
            AgentUsageDaily(day=today, server="mehamakor-admin", kind="connect", name="Claude", calls=2),
        ]
    )
    db.commit()
    admin = make_user(db, role="admin")
    resp = client.get("/admin/analytics", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    assert resp.json()["agent_usage"] == {
        "days": 30,
        "since": None,
        "questions": 7,
        "connections": 3,
        "active_days": 2,
        "assistants": [{"name": "Claude", "count": 5}, {"name": "ChatGPT", "count": 2}],
        "tools": [{"name": "search_businesses", "count": 6}, {"name": "get_business", "count": 1}],
        "left_out": {"ours": 58, "other": 7},
    }


def test_since_names_the_first_counted_day_inside_the_window(db):
    today = israel_today()
    db.add(AgentUsageDaily(day=today - timedelta(days=1), server="mehamakor", kind="call", name="Claude:get_business", calls=1))
    db.add(AgentUsageDaily(day=today - timedelta(days=20), server="mehamakor", kind="client", name="Claude", calls=9))
    db.commit()
    result = summary(db, today=today)
    assert result["since"] == (today - timedelta(days=1)).isoformat()
    assert result["questions"] == 1


def test_no_calls_is_an_empty_summary(db):
    assert summary(db) == {
        "days": 30,
        "since": None,
        "questions": 0,
        "connections": 0,
        "active_days": 0,
        "assistants": [],
        "tools": [],
        "left_out": {"ours": 0, "other": 0},
    }
