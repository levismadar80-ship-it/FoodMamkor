"""MEH-4362 — every MCP tool carries `annotations.title`.

The Claude Connectors Directory form flagged all 10 public tools with
"missing annotations.title" (6/12/2026). Read through the real routes, as a
client reads them, so a tool added later without one goes red here.
"""

import pytest

from app.services.mcp_customer_tools import CUSTOMER_SERVER
from app.services.mcp_owner_tools import OWNER_SERVER
from app.services.mcp_protocol import PUBLIC_SERVER
from app.services.mcp_sdk import listed_tools


def _listed(client, path):
    resp = client.post(path, json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]["tools"]


def test_every_public_tool_has_its_title_in_annotations(client):
    tools = _listed(client, "/mcp")
    assert len(tools) == len(PUBLIC_SERVER.tools)  # the probe saw every tool
    for tool in tools:
        assert tool["annotations"]["title"] == tool["title"], tool["name"]
        hints = tool["annotations"]
        assert hints["readOnlyHint"] is True, tool["name"]
        assert hints["destructiveHint"] is False, tool["name"]
        assert "openWorldHint" in hints, tool["name"]


@pytest.mark.parametrize("server", [OWNER_SERVER, CUSTOMER_SERVER], ids=["owner", "customer"])
def test_owner_and_customer_tools_keep_their_hints_and_gain_the_title(server):
    # listed_tools is what _server_for serves on tools/list for every server.
    for raw, sent in zip(server.tools, listed_tools(server), strict=True):
        out = sent.model_dump(by_alias=True, exclude_none=True)["annotations"]
        assert out["title"] == raw["title"], raw["name"]
        for key, value in (raw.get("annotations") or {}).items():
            assert out[key] == value, (raw["name"], key)
