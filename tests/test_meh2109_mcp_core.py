"""MEH-2109 core hardening: what every MCP server here does the same way.

Behaviour only: each test speaks HTTP to the real routes (/mcp, /mcp/owner)
or calls `handle_message`, and reads what a client would read back.

- an Origin that is present and not ours or an AI app's → 403 (transport
  spec: "If the Origin header is present and invalid, servers MUST respond
  with HTTP 403");
- a malformed or too-old MCP-Protocol-Version header → 400;
- tool arguments are checked against the tool's inputSchema before the
  handler runs, and a null value counts as absent;
- a handler that crashes answers a JSON-RPC internal error, logged at ERROR
  (which Sentry's LoggingIntegration captures), never an HTTP 500;
- every tool call writes one log line: server, tool, outcome, milliseconds.
"""

import logging

from app.services import mcp_protocol
from app.services.mcp_protocol import PUBLIC_SERVER, McpServer, handle_message

CALL = {
    "jsonrpc": "2.0",
    "id": 3,
    "method": "tools/call",
    "params": {"name": "list_categories", "arguments": {}},
}


def _search(arguments):
    return {
        "jsonrpc": "2.0",
        "id": 4,
        "method": "tools/call",
        "params": {"name": "search_businesses", "arguments": arguments},
    }


# --- Origin ---------------------------------------------------------------


def test_a_foreign_origin_is_refused_on_the_public_server(client):
    resp = client.post("/mcp", json=CALL, headers={"Origin": "https://evil.example"})
    assert resp.status_code == 403


def test_a_foreign_origin_is_refused_on_the_owner_server_before_auth(client):
    resp = client.post(
        "/mcp/owner", json=CALL, headers={"Origin": "https://evil.example"}
    )
    assert resp.status_code == 403


def test_no_origin_is_served(client):
    # Claude and ChatGPT call from their servers and send no Origin.
    assert client.post("/mcp", json=CALL).status_code == 200


def test_an_ai_app_origin_is_served(client):
    for origin in ("https://claude.ai", "https://chatgpt.com"):
        resp = client.post("/mcp", json=CALL, headers={"Origin": origin})
        assert resp.status_code == 200, origin


def test_a_local_inspector_origin_is_served(client):
    resp = client.post("/mcp", json=CALL, headers={"Origin": "http://localhost:6274"})
    assert resp.status_code == 200


# --- MCP-Protocol-Version -------------------------------------------------


def test_a_malformed_protocol_version_is_400(client):
    resp = client.post("/mcp", json=CALL, headers={"MCP-Protocol-Version": "banana"})
    assert resp.status_code == 400
    error = resp.json()["error"]
    assert "2025-11-25" in error["data"]["supported"]


def test_a_version_older_than_any_we_speak_is_400(client):
    resp = client.post(
        "/mcp", json=CALL, headers={"MCP-Protocol-Version": "2024-11-05"}
    )
    assert resp.status_code == 400


def test_a_supported_version_is_served(client):
    resp = client.post(
        "/mcp", json=CALL, headers={"MCP-Protocol-Version": "2025-06-18"}
    )
    assert resp.status_code == 200


def test_a_newer_version_is_served_as_our_newest(client):
    # A newer client falls back the way initialize already does; refusing it
    # would break a client that works today.
    resp = client.post(
        "/mcp", json=CALL, headers={"MCP-Protocol-Version": "2026-07-28"}
    )
    assert resp.status_code == 200


# --- central argument validation ------------------------------------------


def test_a_wrong_type_is_a_tool_error_naming_the_argument(client):
    reply = client.post("/mcp", json=_search({"limit": "5"})).json()
    assert reply["result"]["isError"] is True
    assert "limit" in reply["result"]["content"][0]["text"]


def test_an_out_of_range_value_is_a_tool_error(client):
    reply = client.post("/mcp", json=_search({"limit": 10_000})).json()
    assert reply["result"]["isError"] is True
    assert "limit" in reply["result"]["content"][0]["text"]


def test_a_null_value_counts_as_absent(client):
    # OpenAI strict function calling sends null for an optional argument.
    reply = client.post("/mcp", json=_search({"city": None, "limit": None})).json()
    assert reply["result"]["isError"] is False


def test_validation_runs_before_the_handler(db):
    seen = []
    tool = dict(PUBLIC_SERVER.tools[0])
    server = McpServer(
        [tool], {tool["name"]: lambda ctx, args: seen.append(args) or {}}, "x"
    )
    message = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": tool["name"], "arguments": {"no_such_argument": 1}},
    }
    reply = handle_message(db, message, server)
    assert reply["result"]["isError"] is True
    assert seen == []


# --- crash and logging ----------------------------------------------------


def _crashing_server():
    tool = dict(PUBLIC_SERVER.tools[0])

    def boom(ctx, args):
        raise RuntimeError("db went away")

    return McpServer([tool], {tool["name"]: boom}, "x"), tool["name"]


def test_a_crashing_handler_answers_an_internal_error(db, caplog):
    server, name = _crashing_server()
    message = {
        "jsonrpc": "2.0",
        "id": 9,
        "method": "tools/call",
        "params": {"name": name, "arguments": {}},
    }
    with caplog.at_level(logging.INFO, logger=mcp_protocol.__name__):
        reply = handle_message(db, message, server)
    assert reply["id"] == 9
    assert reply["error"]["code"] == mcp_protocol.INTERNAL_ERROR
    assert "db went away" not in reply["error"]["message"]
    errors = [r for r in caplog.records if r.levelno == logging.ERROR]
    assert len(errors) == 1
    assert errors[0].exc_info is not None


def test_every_tool_call_is_logged_with_its_outcome(client, caplog):
    with caplog.at_level(logging.INFO, logger=mcp_protocol.__name__):
        client.post("/mcp", json=CALL)
        client.post("/mcp", json=_search({"limit": "5"}))
    lines = [
        r.getMessage() for r in caplog.records if "mcp tool call" in r.getMessage()
    ]
    assert len(lines) == 2
    assert "server=mehamakor tool=list_categories outcome=ok" in lines[0]
    assert "tool=search_businesses outcome=input_error" in lines[1]


# --- rule-5a review additions ---------------------------------------------


def test_the_site_and_its_previews_are_served(client, monkeypatch):
    # The WebMCP tool POSTs /api/mcp from the page; the browser sends Origin.
    from app.config import settings

    monkeypatch.setattr(settings, "cors_origins", "http://localhost:3000")
    for origin in (
        "https://mehamakor.co.il",
        "https://www.mehamakor.co.il",
        "https://food-mamkor-git-feature-x-levismadar80-ship-its-projects.vercel.app",
        "http://127.0.0.1:6274",
    ):
        resp = client.post("/mcp", json=CALL, headers={"Origin": origin})
        assert resp.status_code == 200, origin
    lookalike = (
        "https://food-mamkor-x-levismadar80-ship-its-projects.vercel.app.evil.example"
    )
    assert (
        client.post("/mcp", json=CALL, headers={"Origin": lookalike}).status_code == 403
    )


def test_an_origin_from_the_cors_setting_is_served(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "cors_origins", "https://partner.example")
    resp = client.post("/mcp", json=CALL, headers={"Origin": "https://partner.example"})
    assert resp.status_code == 200


def test_the_owner_server_checks_the_version_before_the_token(client):
    resp = client.post("/mcp/owner", json=CALL, headers={"MCP-Protocol-Version": "x"})
    assert resp.status_code == 400


def test_arguments_the_validator_cannot_read_are_a_tool_error(client):
    deep: list = []
    for _ in range(900):
        deep = [deep]
    reply = client.post("/mcp", json=_search({"query": deep})).json()
    assert reply["result"]["isError"] is True


def test_a_huge_bad_value_is_not_echoed_whole(client):
    reply = client.post("/mcp", json=_search({"query": "א" * 5000})).json()
    assert reply["result"]["isError"] is True
    assert len(reply["result"]["content"][0]["text"]) < 1000


def test_a_crash_is_logged_as_crash_and_arguments_never_are(db, caplog):
    server, name = _crashing_server()
    message = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": name, "arguments": {"query": "secret-search-text"}},
    }
    with caplog.at_level(logging.INFO, logger=mcp_protocol.__name__):
        handle_message(db, message, server)
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert f"tool={name} outcome=crash" in text
    assert "secret-search-text" not in text


# --- shared AI egress (audit item 1) ----------------------------------------


def test_claude_traffic_gets_its_own_larger_budget(client, monkeypatch):
    # Every Claude user's tool calls leave Anthropic from two published ranges
    # (platform.claude.com/docs/en/api/ip-addresses), so 60/min per IP would
    # be shared by all of them.
    monkeypatch.setenv("TRUSTED_PROXY", "1")
    headers = {"X-Real-IP": "160.79.104.10"}
    statuses = [
        client.post("/mcp", json=CALL, headers=headers).status_code for _ in range(61)
    ]
    assert statuses == [200] * 61


def test_an_unknown_ip_still_stops_at_sixty(client, monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXY", "1")
    headers = {"X-Real-IP": "203.0.113.7"}
    statuses = [
        client.post("/mcp", json=CALL, headers=headers).status_code for _ in range(61)
    ]
    assert statuses[60] == 429


def test_the_vendor_budget_is_still_capped(client, monkeypatch):
    from app.services import mcp_transport

    monkeypatch.setenv("TRUSTED_PROXY", "1")
    headers = {"X-Real-IP": "153.61.208.1"}
    budget = mcp_transport.AI_EGRESS_PER_MINUTE
    statuses = [
        client.post("/mcp", json=CALL, headers=headers).status_code
        for _ in range(budget + 1)
    ]
    assert statuses[budget - 1] == 200
    assert statuses[budget] == 429


def test_a_lookalike_address_is_not_a_vendor():
    from app.services.mcp_transport import is_ai_egress

    assert is_ai_egress("160.79.112.0") is False  # just past the /21
    assert is_ai_egress("not-an-ip") is False
    assert is_ai_egress("153.61.223.255") is True
