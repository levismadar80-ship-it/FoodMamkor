"""MCP protocol answers never become Sentry issues; a tool crash still does.

15/12/2026 morning round: Sentry MEHAMAKOR-BACKEND-2M («Unknown tool:
'__mcp_index_nonexistent__'», 26 events), -2S («Unknown resource») and -2T
(«Method not found»). sentry-sdk's MCP integration captures every exception a
handler raises, so a directory crawler probing names that do not exist opened
error issues. `app/sentry.py` `_drop_reason` class 3 drops those; this test
runs the real stack: Sentry started the way production starts it, the real
/mcp route, and a transport that keeps what would have been sent.

Fresh interpreter for the same reason as test_mcp_sentry_body_replay.py: the
SDK's global patches must not leak into the rest of the suite.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"

SCRIPT = r"""
import json, sys
from fastapi.testclient import TestClient
from sentry_sdk.transport import Transport
from app.main import app
from app.services.mcp_protocol import PUBLIC_SERVER
import sentry_sdk

client_sdk = sentry_sdk.get_client()
assert client_sdk.is_active(), "Sentry did not start"

sent = []


class Keep(Transport):
    def capture_envelope(self, envelope):
        for item in envelope.items:
            event = item.get_event()
            if event is not None:
                sent.append(event)


client_sdk.transport = Keep(client_sdk.options)

CRASH_TOOL = sys.argv[1]


def boom(ctx, arguments):
    raise RuntimeError("probe crash 15-12")


PUBLIC_SERVER.handlers[CRASH_TOOL] = boom

http = TestClient(app)
HEADERS = {"accept": "application/json, text/event-stream"}


def rpc(i, method, params=None):
    body = {"jsonrpc": "2.0", "id": i, "method": method}
    if params is not None:
        body["params"] = params
    return http.post("/mcp", json=body, headers=HEADERS)


rpc(1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                      "clientInfo": {"name": "pytest", "version": "0"}})


def errors_after(step):
    before = len(sent)
    answer = step()
    client_sdk.flush(timeout=5)
    new = sent[before:]
    texts = []
    for event in new:
        values = (event.get("exception") or {}).get("values") or []
        if values:
            texts.extend(f"{v.get('type')}: {v.get('value')}" for v in values)
        else:
            texts.append((event.get("logentry") or {}).get("message") or "")
    return {"status": answer.status_code, "body": answer.text, "events": texts}


out = {
    "unknown_tool": errors_after(lambda: rpc(2, "tools/call", {
        "name": "__mcp_index_nonexistent__", "arguments": {}})),
    "unknown_resource": errors_after(lambda: rpc(3, "resources/read", {
        "uri": "resource://mcpscore/does-not-exist"})),
    # -2T: a crawler asked for a prompt; this server has none.
    "unknown_prompt": errors_after(lambda: rpc(4, "prompts/get", {
        "name": "mcpscore-does-not-exist"})),
    "unknown_method": errors_after(lambda: rpc(5, "no/such-method")),
    "crash": errors_after(lambda: rpc(6, "tools/call", {
        "name": CRASH_TOOL, "arguments": {}})),
}
print("PROBE " + json.dumps(out), flush=True)
"""


def _run(crash_tool: str) -> dict:
    env = {
        **os.environ,
        "BACKEND_SENTRY_DSN": "http://key@127.0.0.1:9/1",
        "ENV": "development",
        "NO_PROXY": "127.0.0.1",
        "no_proxy": "127.0.0.1",
    }
    proc = subprocess.run(
        [sys.executable, "-c", SCRIPT, crash_tool],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=90,
    )
    assert proc.returncode == 0, proc.stderr[-3000:]
    marked = [ln for ln in proc.stdout.splitlines() if ln.startswith("PROBE ")]
    assert len(marked) == 1, proc.stdout[-2000:]
    return json.loads(marked[0].removeprefix("PROBE "))


def test_mcp_client_errors_send_nothing_and_a_crash_still_reports():
    # A tool with no required argument, so the call reaches the handler.
    out = _run("list_categories")

    # The client still gets its JSON-RPC error: only Sentry stops hearing it.
    for case in (
        "unknown_tool",
        "unknown_resource",
        "unknown_prompt",
        "unknown_method",
    ):
        assert '"error"' in out[case]["body"], (case, out[case])
        assert out[case]["events"] == [], (case, out[case]["events"])

    # Control: a real crash reaches Sentry with its own exception, and not
    # again as the generic «Internal error» twin (measured without the fix:
    # RuntimeError, then ToolCrash + MCPError in a second event).
    crash = out["crash"]["events"]
    assert crash == ["RuntimeError: probe crash 15-12"], crash
