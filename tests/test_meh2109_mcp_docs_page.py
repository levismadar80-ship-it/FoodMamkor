"""MEH-2109: the public docs page /mcp (frontend/app/[locale]/mcp/page.js)
lists exactly the tools the live server answers in tools/list, in both
languages, and "mcp" cannot become a business slug.

The page renders one line per `item_<tool>` key of the `mcp_docs` copy
(the e2e spec manual/mcp-docs.spec.ts checks the rendered count against
those keys), so comparing the copy with tools/list holds the page to the
server. The copy files are data, not source text (MEH-3531)."""

import json
from pathlib import Path

import pytest

from app.slug_utils import RESERVED_SLUGS

MESSAGES = Path(__file__).resolve().parents[1] / "frontend/messages"
PREFIX = "item_"


def _live_tool_names(client):
    reply = client.post(
        "/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
    )
    assert reply.status_code == 200
    return {tool["name"] for tool in reply.json()["result"]["tools"]}


@pytest.mark.parametrize("locale", ["he", "en"])
def test_docs_page_lists_every_live_tool_and_no_other(client, locale):
    copy = json.loads((MESSAGES / f"{locale}.json").read_text(encoding="utf-8"))
    tools = copy["mcp_docs"]["sections"]["tools"]
    documented = {k.removeprefix(PREFIX) for k in tools if k.startswith(PREFIX)}
    assert documented == _live_tool_names(client)


def test_mcp_is_reserved_as_a_slug():
    """/[locale]/mcp is a static page; a business there would be unreachable."""
    assert "mcp" in RESERVED_SLUGS


@pytest.mark.parametrize("locale", ["he", "en"])
def test_docs_page_states_the_servers_result_cap(client, locale):
    """The limits line names the same per-search cap the tool schemas enforce."""
    reply = client.post(
        "/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
    )
    caps = {
        tool["inputSchema"]["properties"]["limit"]["maximum"]
        for tool in reply.json()["result"]["tools"]
        if "limit" in tool["inputSchema"].get("properties", {})
    }
    assert len(caps) == 1
    copy = json.loads((MESSAGES / f"{locale}.json").read_text(encoding="utf-8"))
    assert str(caps.pop()) in copy["mcp_docs"]["sections"]["technical"]["limits"]
