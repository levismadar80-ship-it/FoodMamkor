"""MEH-2109 phase 2 — the MCP Apps view for search_businesses.

A host that supports MCP Apps (the `io.modelcontextprotocol/ui` extension)
reads the tool's `_meta.ui.resourceUri`, fetches that `ui://` resource and
renders it in a sandboxed iframe. Read through the real /mcp route, as a host
reads it.
"""

import json
from pathlib import Path

import pytest

from app.services import mcp_apps
from app.services.mcp_customer_tools import CUSTOMER_SERVER
from app.services.mcp_protocol import PUBLIC_SERVER
from app.services.mcp_sdk import _sdk
from app.models import ProducerLocation
from tests.conftest import make_producer

HE_JSON = Path(__file__).resolve().parents[1] / "frontend" / "messages" / "he.json"
LATEST = "2026-07-28"
DISCOVER = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "server/discover",
    "params": {
        "_meta": {
            "io.modelcontextprotocol/protocolVersion": LATEST,
            "io.modelcontextprotocol/clientCapabilities": {},
        }
    },
}


def _rpc(client, method, params=None):
    body = {"jsonrpc": "2.0", "id": 2, "method": method}
    if params is not None:
        body["params"] = params
    resp = client.post("/mcp", json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_discover_advertises_the_apps_extension(client):
    # The 2025 handshake schema has no `extensions` field (the SDK drops it
    # there); hosts of that era go by the tool's _meta.ui alone.
    resp = client.post(
        "/mcp",
        json=DISCOVER,
        headers={"MCP-Protocol-Version": LATEST, "Mcp-Method": "server/discover"},
    )
    assert resp.status_code == 200, resp.text
    caps = resp.json()["result"]["capabilities"]
    assert caps["extensions"][mcp_apps.EXTENSION_ID] == {
        "mimeTypes": ["text/html;profile=mcp-app"]
    }
    assert "resources" in caps


def test_search_and_get_business_point_at_the_view(client):
    tools = {t["name"]: t for t in _rpc(client, "tools/list")["result"]["tools"]}
    for name in ("search_businesses", "get_business"):
        assert tools[name]["_meta"]["ui"]["resourceUri"] == (
            "ui://mehamakor/businesses.html"
        ), name


def test_the_view_is_listed_and_read_with_the_app_mime(client):
    listed = _rpc(client, "resources/list")["result"]["resources"]
    assert [r["uri"] for r in listed] == ["ui://mehamakor/businesses.html"]
    contents = _rpc(
        client, "resources/read", {"uri": "ui://mehamakor/businesses.html"}
    )["result"]["contents"]
    assert len(contents) == 1
    view = contents[0]
    assert view["mimeType"] == "text/html;profile=mcp-app"
    # Photos, the pinned Leaflet build, and the map tiles: nothing else.
    assert view["_meta"]["ui"]["csp"]["resourceDomains"] == [
        "https://img.mehamakor.co.il",  # MEH-4190: our R2 copies
        "https://res.cloudinary.com",
        "https://unpkg.com",
        "https://tile.openstreetmap.org",
    ]
    assert view["text"].startswith("<!DOCTYPE html>")
    assert 'dir="rtl"' in view["text"]
    # MEH-2109 09/12 (ora `color-scheme`): the host may draw it dark.
    assert '<meta name="color-scheme" content="light dark">' in view["text"]
    # Source text on purpose: pytest runs no browser JS. The view's behaviour
    # (hostile name/url/image) was run in Chromium for the PR, see its body.
    assert "fetch(" not in view["text"]
    assert "innerHTML" not in view["text"]


def test_an_unknown_resource_is_an_error_not_a_page(client):
    body = _rpc(client, "resources/read", {"uri": "ui://mehamakor/nope.html"})
    assert "error" in body and "result" not in body


@pytest.mark.parametrize("key", sorted(mcp_apps.LABEL_KEYS))
def test_every_label_is_an_existing_he_json_value(key):
    # No new copy: the view reuses strings the site already shows.
    node = json.loads(HE_JSON.read_text(encoding="utf-8"))
    for part in mcp_apps.LABEL_KEYS[key].split("."):
        node = node[part]
    # The site puts the direction marks on the values (lib/rescue.js
    # pickupEnds); this view has only the label to carry them.
    label = mcp_apps.LABELS[key]
    if key == "pickup_window":
        label = label.replace("\u2066", "").replace("\u2069", "")
    assert label == node


def test_the_customer_server_serves_the_view_its_tool_points_at():
    # It reuses the public tools, so it must also answer resources/read.
    assert CUSTOMER_SERVER.ui_resources == PUBLIC_SERVER.ui_resources
    assert mcp_apps.EXTENSION_ID in _sdk(CUSTOMER_SERVER).extensions


def test_the_constants_are_the_sdks():
    # mcp_apps.py does not import the SDK; it must still speak its names.
    from mcp.server import apps as sdk_apps

    assert mcp_apps.EXTENSION_ID == sdk_apps.EXTENSION_ID
    assert mcp_apps.APP_MIME_TYPE == sdk_apps.APP_MIME_TYPE


def test_search_results_carry_the_map_pin_or_null(client, db):
    # The fullscreen map pins each result at the point the site's own map
    # shows (the primary producer_locations row, ProducerListOut); a business
    # with no such row stays in the list without a pin.
    pinned = make_producer(db, name="מחלבת הכרמל")
    pinned.slug = "carmel-dairy"
    db.add(
        ProducerLocation(
            producer_id=pinned.id,
            kind="branch",
            is_primary=True,
            city="חיפה",
            lat=32.7940812,
            lng=34.989571,
            location_precision="exact",
        )
    )
    unpinned = make_producer(db, name="מחלבת העמק")
    unpinned.slug = "emek-dairy"
    # A home kitchen's point is approximate: the site shows it on a ~1 km
    # grid (ProducerLocationOut), and the AI map must not be sharper.
    home = make_producer(db, name="מחלבת הבית")
    home.slug = "home-dairy"
    db.add(
        ProducerLocation(
            producer_id=home.id,
            kind="branch",
            is_primary=True,
            city="חיפה",
            lat=32.7940812,
            lng=34.989571,
            location_precision="approximate",
        )
    )
    db.commit()
    reply = _rpc(
        client,
        "tools/call",
        {"name": "search_businesses", "arguments": {"query": "מחלבת"}},
    )
    found = {r["slug"]: r for r in reply["result"]["structuredContent"]["results"]}
    assert (found["carmel-dairy"]["lat"], found["carmel-dairy"]["lng"]) == (
        32.79408,
        34.98957,
    )
    assert (found["emek-dairy"].get("lat"), found["emek-dairy"].get("lng")) == (
        None,
        None,
    )
    assert (found["home-dairy"]["lat"], found["home-dairy"]["lng"]) == (32.79, 34.99)


def test_the_view_offers_fullscreen_and_pins_leaflet():
    # Source text on purpose (no browser in pytest): the host only lets a
    # view go fullscreen if ui/initialize declares it, and the browser only
    # runs the CDN file if its bytes match the SRI hash. The Chromium run in
    # the PR body loads the real file through that hash.
    html = mcp_apps.RESULTS_HTML
    assert 'availableDisplayModes:["inline","fullscreen"]' in html
    assert "https://unpkg.com/leaflet@1.9.4/dist/" in html
    assert 'integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="' in html
