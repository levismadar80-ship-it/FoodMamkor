"""MEH-2109: the agent-facing parts of the site. The MCP server card
(frontend/public/.well-known/mcp/server-card.json) points at the server that
really answers, with the versions it really speaks."""

import json
from pathlib import Path

from app.services.mcp_protocol import SUPPORTED_VERSIONS
from tests.conftest import auth_header, make_user

CARD = (
    Path(__file__).resolve().parents[1]
    / "frontend/public/.well-known/mcp/server-card.json"
)


def test_card_names_the_live_route_and_the_versions_the_server_speaks(client):
    card = json.loads(CARD.read_text(encoding="utf-8"))
    [remote] = card["remotes"]
    assert remote["type"] == "streamable-http"
    # The public URL is the frontend's /api rewrite of the backend route.
    assert remote["url"] == "https://mehamakor.co.il/api/mcp"
    path = "/" + remote["url"].split("/api/", 1)[1]
    reply = client.post(
        path,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": remote["supportedProtocolVersions"][0]},
        },
    )
    assert reply.status_code == 200
    assert reply.json()["result"]["protocolVersion"] == SUPPORTED_VERSIONS[0]
    assert tuple(remote["supportedProtocolVersions"]) == SUPPORTED_VERSIONS


def test_pricing_cannot_be_a_business_slug(client, db):
    """/pricing redirects to /join/pricing, so a business there is unreachable."""
    admin = make_user(db, role="admin")
    resp = client.post(
        "/admin/producers",
        json={"name": "עסק", "slug": "pricing", "city": "חיפה"},
        headers=auth_header(admin),
    )
    assert resp.status_code == 400, resp.text


def test_webmcp_tool_is_a_subset_of_the_server_tool():
    """frontend/lib/webmcp-search-tool.json: every argument the browser tool
    offers exists on the server's search_businesses with the same type."""
    from app.services.mcp_protocol import TOOLS

    web = json.loads(
        (CARD.parents[3] / "lib/webmcp-search-tool.json").read_text(encoding="utf-8")
    )
    [server] = [t for t in TOOLS if t["name"] == web["name"]]
    server_props = server["inputSchema"]["properties"]
    for name, prop in web["inputSchema"]["properties"].items():
        assert name in server_props, name
        assert prop["type"] == server_props[name]["type"], name
    assert web["annotations"]["readOnlyHint"] is True
