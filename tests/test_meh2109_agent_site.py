"""MEH-2109: the agent-facing parts of the site. The MCP server card
(frontend/public/.well-known/mcp/server-card.json) points at the server that
really answers, with the versions it really speaks."""

import json
import os
from pathlib import Path

from app.services.mcp_protocol import SERVER_INFO
from app.services.mcp_sdk import SUPPORTED_VERSIONS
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
            # initialize belongs to the 2025 handshake era; the 2026-07-28
            # era has no handshake (the SDK serves both).
            "params": {
                "protocolVersion": remote["supportedProtocolVersions"][1],
                "capabilities": {},
                "clientInfo": {"name": "pytest", "version": "0"},
            },
        },
    )
    assert reply.status_code == 200
    assert reply.json()["result"]["protocolVersion"] == SUPPORTED_VERSIONS[1]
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


def test_webmcp_tool_takes_every_argument_of_the_server_tool():
    """frontend/lib/webmcp-search-tool.json carries the server's own input
    schema, so a filter added to search_businesses reaches the agent in the
    browser too. Rewrite it: UPDATE_WEBMCP_TOOL=1 pytest <this test>."""
    from app.services.mcp_protocol import TOOLS

    path = CARD.parents[3] / "lib/webmcp-search-tool.json"
    web = json.loads(path.read_text(encoding="utf-8"))
    [server] = [t for t in TOOLS if t["name"] == web["name"]]
    if os.environ.get("UPDATE_WEBMCP_TOOL"):
        web["inputSchema"] = server["inputSchema"]
        text = json.dumps(web, ensure_ascii=False, indent=2) + "\n"
        path.write_text(text, encoding="utf-8")
    assert web["inputSchema"] == server["inputSchema"], "stale: UPDATE_WEBMCP_TOOL=1"
    assert web["annotations"]["readOnlyHint"] is True


PUBLIC = CARD.parents[2]
SITE = "https://mehamakor.co.il"


def _public_file(url):
    """The file in frontend/public that a site URL is served from."""
    assert url.startswith(SITE + "/"), url
    return PUBLIC / url[len(SITE) + 1 :]


def test_server_card_is_branded_with_icons_that_exist():
    card = json.loads(CARD.read_text(encoding="utf-8"))
    assert card["title"] and card["description"]
    assert card["icons"]
    for icon in card["icons"]:
        assert _public_file(icon["src"]).is_file(), icon["src"]


def test_agent_catalogs_list_valid_entries_that_resolve():
    """ARD (/.well-known/ard.json) and the AI Catalog alias: every entry has a
    domain-anchored urn:air id, a displayName, a type and exactly one of
    url/data, and the MCP entry points at the card this repo serves."""
    for name in ("ard.json", "ai-catalog.json"):
        doc = json.loads((PUBLIC / ".well-known" / name).read_text(encoding="utf-8"))
        assert doc["specVersion"] == "1.0", name
        ids = [e["identifier"] for e in doc["entries"]]
        assert len(ids) == len(set(ids)), name
        for entry in doc["entries"]:
            assert entry["identifier"].startswith("urn:air:mehamakor.co.il:"), entry
            assert entry["displayName"] and entry["type"], entry
            assert ("url" in entry) != ("data" in entry), entry
        [mcp] = [
            e for e in doc["entries"] if e["type"] == "application/mcp-server-card+json"
        ]
        assert _public_file(mcp["url"]) == CARD, name
        from app.services.mcp_protocol import TOOLS

        assert set(mcp["capabilities"]) == {t["name"] for t in TOOLS}, name


def test_card_names_the_registry_entry_and_the_version_the_server_reports():
    """MEH-2109: the card, the server's initialize answer and the registry entry
    (docs/mcp/server.json, il.co.mehamakor/mehamakor) carry one
    name and one version, so a client that reads the card meets the server it
    names."""
    card = json.loads(CARD.read_text(encoding="utf-8"))
    assert card["name"] == "il.co.mehamakor/mehamakor"
    assert card["version"] == SERVER_INFO["version"]


def test_card_lists_every_tool_the_public_server_has():
    """MEH-2109 (ora phase 1): the card's tools[] is the server's tool list,
    name, title and description, in the server's order."""
    from app.services.mcp_protocol import TOOLS

    card = json.loads(CARD.read_text(encoding="utf-8"))
    expected = [
        {"name": t["name"], "title": t["title"], "description": t["description"]}
        for t in TOOLS
    ]
    assert card["tools"] == expected
