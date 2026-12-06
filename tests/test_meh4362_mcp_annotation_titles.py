"""MEH-4362 — every MCP tool carries `annotations.title`.

The Claude Connectors Directory form flagged all 10 public tools with
"missing annotations.title" (6/12/2026). Read through the real routes, as a
client reads them, so a tool added later without one goes red here.
"""

from app.services.mcp_owner_tools import OWNER_SERVER
from app.services.mcp_protocol import PUBLIC_SERVER


def _listed(client, path):
    resp = client.post(path, json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]["tools"]


def test_every_public_tool_has_its_title_in_annotations(client):
    tools = _listed(client, "/mcp")
    assert len(tools) == len(PUBLIC_SERVER.tools)  # the probe saw every tool
    for tool in tools:
        assert tool["annotations"]["title"] == tool["title"], tool["name"]
        assert tool["annotations"]["readOnlyHint"] is True, tool["name"]


def test_owner_tools_keep_their_hints_and_gain_the_title():
    from app.services.mcp_sdk import _with_annotation_title

    for tool in OWNER_SERVER.tools:
        out = _with_annotation_title(tool)
        assert out["annotations"]["title"] == tool["title"]
        for key, value in (tool.get("annotations") or {}).items():
            assert out["annotations"][key] == value
