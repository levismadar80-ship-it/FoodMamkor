"""MCP outage 07/12/2026: with Sentry on, POST /mcp never answered.

sentry-sdk's FastAPI integration reads the request body before the route runs.
The MCP SDK then read the body again from the raw ASGI `receive`, which had
nothing left to give, so every MCP call hung until the client hung up, holding
a bulkhead slot, and production answered 503 «עמוס». Tests never saw it because
Sentry is off under pytest.

This test turns Sentry on the way production does (BACKEND_SENTRY_DSN set
before `app.main` is imported) in a fresh interpreter, so the SDK's global
patches never leak into the rest of the suite, and calls the real route.
The DSN points at a closed local port: events are dropped, nothing leaves.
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
from app.main import app
import sentry_sdk

assert sentry_sdk.get_client().is_active(), "Sentry did not start"

client = TestClient(app)
answers = []
for body in (
    {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-06-18", "capabilities": {},
        "clientInfo": {"name": "pytest", "version": "0"}}},
    {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
):
    resp = client.post("/mcp", json=body,
                       headers={"accept": "application/json, text/event-stream"})
    answers.append({"status": resp.status_code, "body": resp.text})
print("MCP-ANSWERS " + json.dumps(answers), flush=True)
"""


def test_mcp_answers_with_sentry_on():
    env = {
        **os.environ,
        "BACKEND_SENTRY_DSN": "http://key@127.0.0.1:9/1",
        # app/sentry.py reads ENV; no proxy, so the dropped events stay local.
        "ENV": "development",
        "NO_PROXY": "127.0.0.1",
        "no_proxy": "127.0.0.1",
    }
    proc = subprocess.run(
        [sys.executable, "-c", SCRIPT],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, proc.stderr[-2000:]
    marked = [ln for ln in proc.stdout.splitlines() if ln.startswith("MCP-ANSWERS ")]
    assert len(marked) == 1, proc.stdout[-2000:]
    answers = json.loads(marked[0].removeprefix("MCP-ANSWERS "))
    assert [a["status"] for a in answers] == [200, 200], answers
    assert json.loads(answers[0]["body"])["result"]["serverInfo"]["name"] == "mehamakor"
    assert json.loads(answers[1]["body"])["result"]["tools"], answers[1]
