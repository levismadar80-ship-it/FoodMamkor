"""MEH-2109: every MCP server names the Mehamakor logo in its serverInfo.

claude.ai showed only the letter «מ» on the custom connector (Sapir 10/12).
Claude's icon comes from the domain's favicon today; `icons` and
`websiteUrl` are the MCP-native fields (spec 2025-11-25, SEP-973) that
clients read, so each server declares them. Behaviour: a real initialize.
"""

import pytest

from app.services.mcp_protocol import SERVER_ICONS, SERVER_WEBSITE

PROTOCOL = "2025-11-25"


def _init(client, path):
    resp = client.post(
        path,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": PROTOCOL,
                "capabilities": {},
                "clientInfo": {"name": "pytest", "version": "0"},
            },
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]["serverInfo"]


def test_public_server_declares_the_logo_and_website(client):
    info = _init(client, "/mcp")
    assert info["websiteUrl"] == SERVER_WEBSITE == "https://mehamakor.co.il"
    srcs = [icon["src"] for icon in info["icons"]]
    assert "https://mehamakor.co.il/icon-512.png" in srcs, info
    assert all(src.startswith("https://mehamakor.co.il/") for src in srcs)
    assert [i["src"] for i in SERVER_ICONS] == srcs


@pytest.mark.parametrize("module", ["mcp_owner_tools", "mcp_customer_tools"])
def test_signed_in_servers_carry_the_same_icons(module):
    import importlib

    from app.services.mcp_sdk import _server_for

    server = importlib.import_module(f"app.services.{module}")
    found = [v for v in vars(server).values() if type(v).__name__ == "McpServer"]
    assert found, module
    built = _server_for(found[0])
    assert [i.src for i in built.icons or []] == [i["src"] for i in SERVER_ICONS]
    assert built.website_url == SERVER_WEBSITE
