"""MEH-2109 core hardening: what every MCP server here does the same way.

Behaviour only: each test speaks HTTP to the real routes (/mcp, /mcp/owner)
or calls `call_tool`, and reads what a client would read back.

- an Origin that is present and not ours or an AI app's → 403 (transport
  spec: "If the Origin header is present and invalid, servers MUST respond
  with HTTP 403");
- an MCP-Protocol-Version header we do not speak (malformed, older or
  newer) → 400 naming the ones we do;
- tool arguments are checked against the tool's inputSchema before the
  handler runs, and a null value counts as absent;
- a handler that crashes answers a JSON-RPC internal error, logged at ERROR
  (which Sentry's LoggingIntegration captures), never an HTTP 500;
- every tool call writes one log line: server, tool, outcome, milliseconds;
- the protocol itself is the official SDK's: the 2026-07-28 per-request era
  is served next to the 2025 handshake era.
"""

import asyncio
import logging
from datetime import date

import pytest

from app.services import mcp_protocol
from app.services.mcp_protocol import PUBLIC_SERVER, McpServer, ToolCrash, call_tool
from tests.conftest import make_user
from tests.test_meh2109_customer_server import _connect_customer
from tests.test_owner_mcp_oauth import _connect, _owner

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
        "/mcp", json=CALL, headers={"MCP-Protocol-Version": "2024-10-07"}
    )
    assert resp.status_code == 400


def test_a_supported_version_is_served(client):
    resp = client.post(
        "/mcp", json=CALL, headers={"MCP-Protocol-Version": "2025-06-18"}
    )
    assert resp.status_code == 200


MODERN_META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
}


def _modern(method, params, version="2026-07-28"):
    headers = {"MCP-Protocol-Version": version, "Mcp-Method": method}
    if "name" in params:
        headers["Mcp-Name"] = params["name"]
    meta = {**MODERN_META, "io.modelcontextprotocol/protocolVersion": version}
    body = {
        "jsonrpc": "2.0",
        "id": 5,
        "method": method,
        "params": {**params, "_meta": meta},
    }
    return body, headers


def test_a_2026_client_is_served_by_the_sdk(client):
    # MEH-2109: the SDK speaks the 2026-07-28 per-request era, which our own
    # dispatcher never did.
    body, headers = _modern("tools/call", {"name": "list_categories", "arguments": {}})
    resp = client.post("/mcp", json=body, headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["result"]["isError"] is False


@pytest.mark.parametrize("era", ["2026", "2025"])
def test_a_version_newer_than_any_we_speak_is_refused(client, era):
    # Rule-5a review: one answer whatever the body's era, naming what we speak
    # (before, a 2025-shaped body got the SDK's «params._meta» error).
    if era == "2026":
        body, headers = _modern("tools/list", {}, version="2027-01-01")
    else:
        body, headers = CALL, {"MCP-Protocol-Version": "2027-01-01"}
    resp = client.post("/mcp", json=body, headers=headers)
    assert resp.status_code == 400
    error = resp.json()["error"]
    assert error["code"] == mcp_protocol.INVALID_REQUEST
    assert error["data"]["supported"][0] == "2026-07-28"


def test_a_non_json_result_is_an_internal_error_without_its_text(client, monkeypatch):
    # Rule-5a review: a handler returning a value JSON cannot hold reached the
    # client as {"code": 0, "message": "Object of type date is not JSON …"}.
    monkeypatch.setitem(
        PUBLIC_SERVER.handlers,
        "list_categories",
        lambda ctx, args: {"d": date(2026, 1, 1)},
    )
    for body, headers in (
        (CALL, {}),
        _modern("tools/call", {"name": "list_categories", "arguments": {}}),
    ):
        resp = client.post("/mcp", json=body, headers=headers)
        assert resp.json()["error"]["code"] == mcp_protocol.INTERNAL_ERROR, resp.text
        assert "JSON" not in resp.text and "date" not in resp.text


def test_a_tool_handler_runs_off_the_event_loop(client, monkeypatch):
    # The handlers are synchronous SQLAlchemy; on the loop they would stall
    # every other request.
    seen = []

    def where(ctx, args):
        try:
            asyncio.get_running_loop()
            seen.append("loop")
        except RuntimeError:
            seen.append("thread")
        return {"categories": []}

    monkeypatch.setitem(PUBLIC_SERVER.handlers, "list_categories", where)
    assert client.post("/mcp", json=CALL).status_code == 200
    assert seen == ["thread"]


def test_the_2026_era_reaches_the_owners_own_business(client, db):
    # The per-request era is its own SDK code path for the request context.
    owner, producer = _owner(db)
    _, tokens = _connect(client, owner)
    body, headers = _modern("tools/call", {"name": "get_my_business", "arguments": {}})
    assert client.post("/mcp/owner", json=body, headers=headers).status_code == 401
    headers["authorization"] = f"Bearer {tokens['access_token']}"
    resp = client.post("/mcp/owner", json=body, headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["result"]["structuredContent"]["slug"] == producer.slug


def test_the_2026_era_serves_a_connected_customer(client, db, monkeypatch):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    user = make_user(db, email="modern-customer@example.com")
    _, tokens = _connect_customer(client, user)
    body, headers = _modern("tools/list", {})
    assert client.post("/mcp/customer", json=body, headers=headers).status_code == 401
    headers["authorization"] = f"Bearer {tokens['access_token']}"
    resp = client.post("/mcp/customer", json=body, headers=headers)
    assert resp.status_code == 200, resp.text
    assert "search_businesses" in {t["name"] for t in resp.json()["result"]["tools"]}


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
    result = call_tool(server, db, tool["name"], {"no_such_argument": 1})
    assert result["isError"] is True
    assert seen == []


# --- crash and logging ----------------------------------------------------


def _crashing_server():
    tool = dict(PUBLIC_SERVER.tools[0])

    def boom(ctx, args):
        raise RuntimeError("db went away")

    return McpServer([tool], {tool["name"]: boom}, "x"), tool["name"]


def test_a_crashing_handler_is_logged_and_raised_as_a_crash(db, caplog):
    server, name = _crashing_server()
    with caplog.at_level(logging.INFO, logger=mcp_protocol.__name__):
        with pytest.raises(ToolCrash):
            call_tool(server, db, name, {})
    errors = [r for r in caplog.records if r.levelno == logging.ERROR]
    assert len(errors) == 1
    assert errors[0].exc_info is not None


def test_a_crash_answers_an_internal_error_over_http(client, monkeypatch):
    def boom(ctx, args):
        raise RuntimeError("db went away")

    monkeypatch.setitem(PUBLIC_SERVER.handlers, "list_categories", boom)
    resp = client.post("/mcp", json=CALL)
    assert resp.status_code == 200
    reply = resp.json()
    assert reply["id"] == 3
    assert reply["error"]["code"] == mcp_protocol.INTERNAL_ERROR
    assert "db went away" not in resp.text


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


def test_arguments_too_deep_to_read_are_refused_not_a_500(client):
    # The SDK's JSON parser stops at its recursion limit: a 400 parse error.
    deep: list = []
    for _ in range(900):
        deep = [deep]
    resp = client.post("/mcp", json=_search({"query": deep}))
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == -32700


def test_a_lone_surrogate_is_refused_not_a_500(client):
    body = (
        b'{"jsonrpc":"2.0","id":4,"method":"tools/call","params":'
        b'{"name":"search_businesses","arguments":{"query":"\\ud800"}}}'
    )
    resp = client.post(
        "/mcp", content=body, headers={"content-type": "application/json"}
    )
    # The SDK's parser refuses it before any tool runs.
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == -32700


def test_a_huge_bad_value_is_not_echoed_whole(client):
    reply = client.post("/mcp", json=_search({"query": "א" * 5000})).json()
    assert reply["result"]["isError"] is True
    assert len(reply["result"]["content"][0]["text"]) < 1000


def test_a_crash_is_logged_as_crash_and_arguments_never_are(db, caplog):
    server, name = _crashing_server()
    with caplog.at_level(logging.INFO, logger=mcp_protocol.__name__):
        with pytest.raises(ToolCrash):
            call_tool(server, db, name, {"query": "secret-search-text"})
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert f"tool={name} outcome=crash" in text
    assert "secret-search-text" not in text
