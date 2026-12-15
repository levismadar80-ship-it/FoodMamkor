"""MEH-2109 (14/12/2026): the agent's event categories are the site's.

search_events offers a category filter (an enum in its inputSchema), refuses
any other word, and tells the app what each category is (outputSchema docs).
All three used to be a hand copy of the four words in
app/routers/events.py EVENT_CATEGORIES. A category renamed on the site would
have left the agent offering the old word and refusing the new one, with no
test going red.

The case renames a category in the site's list before the MCP modules load,
in a fresh interpreter (the modules read the list once, at import), and checks
that the tool schema, the filter and the docs all carry the new word.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1] / "backend"

SCRIPT = r"""
import json
import app.routers.events as events

events.EVENT_CATEGORIES = (("שוק", "market"), ("קטיף עצמי", "harvest"),
                           ("טעימות", "tasting"), ("אחר", "other"))

from app.services import mcp_activities, mcp_output_docs

tool = next(t for t in mcp_activities.TOOLS if t["name"] == "search_events")
print("RESULT " + json.dumps({
    "enum": tool["inputSchema"]["properties"]["category"]["enum"],
    "accepted": list(mcp_activities.EVENT_CATEGORIES),
    "doc": mcp_output_docs.OUTPUT_DOCS["search_events"]["results[].category"],
}, ensure_ascii=False), flush=True)
"""


def _run() -> dict:
    env = {
        **os.environ,
        # Import only: nothing connects, so any URL and secret will do.
        "DATABASE_URL": os.environ.get("DATABASE_URL", "postgresql://x@localhost/x"),
        "JWT_SECRET_KEY": os.environ.get("JWT_SECRET_KEY", "test-only"),
    }
    proc = subprocess.run(
        [sys.executable, "-c", SCRIPT],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    lines = [ln for ln in proc.stdout.splitlines() if ln.startswith("RESULT ")]
    assert lines, f"script did not report:\n{proc.stdout}\n{proc.stderr}"
    return json.loads(lines[-1][len("RESULT ") :])


def test_a_renamed_site_category_reaches_the_agent_schema_filter_and_docs():
    got = _run()
    assert got["enum"] == ["שוק", "קטיף עצמי", "טעימות", "אחר"]
    assert got["accepted"] == got["enum"]
    assert "קטיף עצמי" in got["doc"]
    assert "קטיף," not in got["doc"]  # the old word is gone, not kept beside
