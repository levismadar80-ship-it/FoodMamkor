"""Refs MEH-2109 (07/12/2026): counting AI assistants that call the MCP servers.

Behaviour only: real JSON-RPC calls to POST /mcp, then the counts read back
from `agent_usage_daily` and from GET /admin/analytics (the admin card
«סוכני AI באתר»).
"""

from datetime import timedelta

import pytest

import app.services.agent_usage as agent_usage_module
from app.models import AgentUsageDaily
from app.services.agent_usage import OTHER, agent_family, summary
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_user


@pytest.fixture(autouse=True)
def _fresh_buffer():
    """Counts other tests' MCP calls left in memory are not this test's."""
    agent_usage_module._pending.clear()
    yield
    agent_usage_module._pending.clear()


def _post(client, method, params=None, user_agent="Claude-User/1.0"):
    body = {"jsonrpc": "2.0", "id": 1, "method": method}
    if params is not None:
        body["params"] = params
    resp = client.post("/mcp", json=body, headers={"user-agent": user_agent})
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
    }
    assert {ua: agent_family(ua) for ua in cases} == cases


def test_each_post_counts_the_assistant_and_each_tool_call_counts_the_tool(client, db):
    _post(client, "tools/list")
    _post(client, "tools/call", {"name": "list_categories", "arguments": {}})
    _post(client, "tools/list", user_agent="ChatGPT-User/1.0")
    assert _rows(db) == {
        ("mehamakor", "client", "Claude"): 2,
        ("mehamakor", "client", "ChatGPT"): 1,
        ("mehamakor", "tool", "list_categories"): 1,
    }


def test_an_unknown_tool_is_not_stored_as_a_name(client, db):
    reply = _post(client, "tools/call", {"name": "x" * 200, "arguments": {}})
    assert "error" in reply or reply["result"].get("isError")
    rows = _rows(db)
    assert rows == {("mehamakor", "client", "Claude"): 1}


def test_a_broken_writer_never_breaks_the_call_and_keeps_the_counts(
    client, db, monkeypatch
):
    def broken():
        raise RuntimeError("db down")

    monkeypatch.setattr(agent_usage_module, "_writer_engine", broken)
    monkeypatch.setattr(agent_usage_module, "FLUSH_SECONDS", 0.0)
    reply = _post(client, "tools/call", {"name": "list_categories", "arguments": {}})
    assert reply["result"]["isError"] is False
    assert dict(agent_usage_module._pending) == {
        ("mehamakor", "client", "Claude"): 1,
        ("mehamakor", "tool", "list_categories"): 1,
    }
    monkeypatch.undo()
    assert _rows(db) == {
        ("mehamakor", "client", "Claude"): 1,
        ("mehamakor", "tool", "list_categories"): 1,
    }


def test_a_call_writes_nothing_until_the_flush_is_due(client, db, monkeypatch):
    # The fix for the rule-5a finding: no second DB connection inside a call.
    monkeypatch.setattr(agent_usage_module, "FLUSH_SECONDS", 3600.0)
    monkeypatch.setattr(
        agent_usage_module, "_last_flush", agent_usage_module.time.monotonic()
    )
    _post(client, "tools/call", {"name": "list_categories", "arguments": {}})
    db.expire_all()
    assert db.query(AgentUsageDaily).count() == 0
    assert sum(agent_usage_module._pending.values()) == 2


def test_a_due_flush_after_the_call_writes_the_counts(client, db, monkeypatch):
    monkeypatch.setattr(agent_usage_module, "FLUSH_SECONDS", 0.0)
    _post(client, "tools/list")
    db.expire_all()
    assert db.query(AgentUsageDaily).count() == 1
    assert not agent_usage_module._pending


def test_admin_analytics_shows_the_last_30_days_only(client, db):
    today = israel_today()
    db.add_all(
        [
            AgentUsageDaily(
                day=today, server="mehamakor", kind="client", name="Claude", calls=5
            ),
            AgentUsageDaily(
                day=today - timedelta(days=29),
                server="mehamakor",
                kind="client",
                name="ChatGPT",
                calls=2,
            ),
            AgentUsageDaily(
                day=today - timedelta(days=30),
                server="mehamakor",
                kind="client",
                name="Gemini",
                calls=9,
            ),
            AgentUsageDaily(
                day=today,
                server="mehamakor",
                kind="tool",
                name="search_businesses",
                calls=4,
            ),
        ]
    )
    db.commit()
    admin = make_user(db, role="admin")
    resp = client.get("/admin/analytics", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    assert resp.json()["agent_usage"] == {
        "days": 30,
        "requests": 7,
        "active_days": 2,
        "clients": [{"name": "Claude", "count": 5}, {"name": "ChatGPT", "count": 2}],
        "tools": [{"name": "search_businesses", "count": 4}],
    }


def test_no_calls_is_an_empty_summary(db):
    assert summary(db) == {
        "days": 30,
        "requests": 0,
        "active_days": 0,
        "clients": [],
        "tools": [],
    }


# MEH-4593: exclude only observed monitor/script identifiers, not arbitrary substrings.
@pytest.mark.parametrize(
    "user_agent",
    [
        "Better Stack Better Uptime Bot Mozilla/5.0",
        "Better Uptime Bot Mozilla/5.0",
        "mehamakor-mcp-journey/1.0 (+https://mehamakor.co.il)",
        "mehamakor-agent-questions",
    ],
)
def test_known_probe_responses_are_unchanged_without_client_or_tool_counts(
    client, db, user_agent
):
    _post(client, "tools/list", user_agent=user_agent)
    args = {"name": "list_categories", "arguments": {}}
    ignored = _post(client, "tools/call", args, user_agent=user_agent)
    assert ignored["result"]["isError"] is False
    assert _rows(db) == {}
    ordinary = _post(
        client, "tools/call", args, user_agent="Claude-User/1.0 (betterstack)"
    )
    assert ordinary == ignored
    assert _rows(db) == {
        ("mehamakor", "client", "Claude"): 1,
        ("mehamakor", "tool", "list_categories"): 1,
    }


@pytest.mark.parametrize(
    ("user_agent", "family"),
    [
        ("betterstack-monitor/1", OTHER),
        ("BetterUptime", OTHER),
        ("mehamakor-mcp-journey/1.0", OTHER),
        ("Claude-User/1.0 (mehamakor-mcp-journey)", "Claude"),
        ("ChatGPT-User/1.0 Better Uptime", "ChatGPT"),
    ],
)
def test_unverified_user_agent_substrings_remain_counted(
    client, db, user_agent, family
):
    _post(client, "tools/list", user_agent=user_agent)
    assert _rows(db) == {("mehamakor", "client", family): 1}
