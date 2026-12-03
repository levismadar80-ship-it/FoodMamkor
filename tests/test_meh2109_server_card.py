"""MEH-2109: the MCP server card the site publishes
(frontend/public/.well-known/mcp/server-card.json) points at the server that
really answers, with the versions it really speaks."""

import json
from pathlib import Path

from app.services.mcp_protocol import SUPPORTED_VERSIONS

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
