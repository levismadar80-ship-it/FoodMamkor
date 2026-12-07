"""Sentry never receives what a visitor typed (07/12/2026, Sapir).

Sentry's FastAPI integration copied every JSON request body up to 10 KB into
its error events: MCP tool arguments, form fields, search text. docs/MCP.md
promises arguments are never logged, and that read is also what made every
/api/mcp call hang on production. init_sentry() now sets
`max_request_body_size="never"` and `include_local_variables=False` (a stack
frame's locals hold the parsed body too).

Behaviour, not config text: the real init_sentry() runs with a transport that
keeps events in memory, a route raises while handling a JSON body, and the
test reads the event Sentry would have sent. It runs in a fresh interpreter:
the integration patches FastAPI globally, and in-process it changed how later
tests' routes behave.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
TYPED_TEXT = "example-visitor-typed-this-0712"

SCRIPT = r"""
import json, os
import sentry_sdk
from sentry_sdk.transport import Transport

events = []

class Keep(Transport):
    def capture_envelope(self, envelope):
        for item in envelope.items:
            event = item.get_event()
            if event is not None:
                events.append(event)

real_init = sentry_sdk.init
sentry_sdk.init = lambda *a, **kw: real_init(*a, **kw, transport=Keep)

from app.sentry import init_sentry
init_sentry()

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

app = FastAPI()  # built after init: the integration wraps routes at creation

@app.post("/boom")
async def boom(request: Request):
    payload = await request.json()  # a local that holds what was typed
    raise RuntimeError("boom for the body test " + str(len(payload)))

with TestClient(app, raise_server_exceptions=False) as client:
    status = client.post("/boom", json={"query": os.environ["BODY_MARKER"]}).status_code
sentry_sdk.flush()
errors = [e for e in events if e.get("exception")]
print(json.dumps({
    "status": status,
    "errors": len(errors),
    "data": [e.get("request", {}).get("data") for e in errors],
    "marker_seen": any(
        os.environ["BODY_MARKER"] in json.dumps(e, default=str) for e in errors
    ),
}))
"""


def _run() -> dict:
    env = {
        **os.environ,
        "BACKEND_SENTRY_DSN": "https://public@sentry.invalid/1",
        "ENV": "production",
        "PYTHONPATH": str(BACKEND),
        # Not in argv: Sentry copies sys.argv into every event's extra.
        "BODY_MARKER": TYPED_TEXT,
    }
    out = subprocess.run(
        [sys.executable, "-c", SCRIPT],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
        check=True,
    )
    return json.loads(out.stdout.strip().splitlines()[-1])


def test_error_event_carries_no_request_body():
    result = _run()
    assert result["status"] == 500
    # The control: the error really reached Sentry, so a missing body below
    # is the setting and not a dead pipeline.
    assert result["errors"] == 1, result
    # The SDK leaves an empty value plus a «removed by config» note in _meta.
    assert not result["data"][0], result
    assert result["marker_seen"] is False
