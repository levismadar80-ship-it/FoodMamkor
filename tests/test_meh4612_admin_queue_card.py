"""MEH-4612 item 10: the approval queue as cards in the chat (MCP Apps).

list_pending_businesses on the ADMIN server points at `ui://mehamakor/
admin-queue.html`; no other server serves or links it. The card is read-only:
no phone, no email, no button. Every label is an existing he.json value.
"""

import json
import re
from pathlib import Path

import pytest

from app.services import mcp_apps, mcp_apps_admin
from app.services.mcp_admin_tools import ADMIN_SERVER
from app.services.mcp_customer_tools import CUSTOMER_SERVER
from app.services.mcp_protocol import PUBLIC_SERVER
from app.services.mcp_sdk import _sdk
from tests.conftest import make_producer
from tests.test_admin_mcp import _admin, _call, _connect_admin, _mcp, admin_on  # noqa: F401

HE = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/messages/he.json").read_text(
        encoding="utf-8"
    )
)
URI = "ui://mehamakor/admin-queue.html"
# What the page may read from a queue row. Nothing else.
ALLOWED_ROW_KEYS = {
    "name",
    "status_he",
    "city",
    "kind",
    "business_days_waiting",
    "has_owner",
    "possible_duplicate",
    "missing",
    "admin_edit_url",
}


@pytest.fixture
def token(client, db, admin_on):  # noqa: F811 — the fixture imported above
    _, tokens = _connect_admin(client, _admin(db))
    return tokens["access_token"]


def _rpc(client, token, method, params=None):
    body = {"jsonrpc": "2.0", "id": 2, "method": method}
    if params is not None:
        body["params"] = params
    resp = _mcp(client, token, body)
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_the_admin_queue_tool_points_at_the_card_and_only_it(client, token):
    tools = {t["name"]: t for t in _rpc(client, token, "tools/list")["result"]["tools"]}
    assert tools["list_pending_businesses"]["_meta"]["ui"]["resourceUri"] == URI
    others = [n for n, t in tools.items() if n != "list_pending_businesses"]
    assert others
    assert [n for n in others if "ui" in (tools[n].get("_meta") or {})] == []


def test_the_admin_server_lists_and_reads_the_card(client, token):
    listed = _rpc(client, token, "resources/list")["result"]["resources"]
    assert [r["uri"] for r in listed] == [URI]
    contents = _rpc(client, token, "resources/read", {"uri": URI})["result"]["contents"]
    assert len(contents) == 1
    assert contents[0]["mimeType"] == mcp_apps.APP_MIME_TYPE
    assert contents[0]["text"] == mcp_apps_admin.QUEUE_HTML
    assert contents[0]["text"].startswith("<!DOCTYPE html>")
    assert 'dir="rtl"' in contents[0]["text"]


def test_the_admin_server_does_not_serve_the_public_view(client, token):
    body = _rpc(
        client, token, "resources/read", {"uri": "ui://mehamakor/businesses.html"}
    )
    assert "error" in body and "result" not in body


def test_the_public_customer_and_owner_servers_never_get_the_card(client):
    assert URI not in PUBLIC_SERVER.ui_resources
    assert URI not in CUSTOMER_SERVER.ui_resources
    assert URI in ADMIN_SERVER.ui_resources
    for server in (PUBLIC_SERVER, CUSTOMER_SERVER):
        assert all(
            (t.get("_meta") or {}).get("ui", {}).get("resourceUri") != URI
            for t in server.tools
        )
    # Through the real public route, as a host reads it.
    resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "resources/read",
            "params": {"uri": URI},
        },
    )
    body = resp.json()
    assert "error" in body and "result" not in body
    listed = client.post(
        "/mcp", json={"jsonrpc": "2.0", "id": 3, "method": "resources/list"}
    ).json()["result"]["resources"]
    assert URI not in [r["uri"] for r in listed]
    assert mcp_apps.EXTENSION_ID in _sdk(ADMIN_SERVER).extensions


def test_the_owner_server_has_no_views():
    from app.services.mcp_owner_tools import OWNER_SERVER

    assert OWNER_SERVER.ui_resources == {}


def test_the_queue_result_carries_what_the_card_reads(client, db, token):
    make_producer(db, name="מאפיית הדקל", city="חיפה", status="pending")
    result = _call(client, token, "list_pending_businesses")
    sc = result["structuredContent"]
    assert sc["count"] == 1
    row = sc["businesses"][0]
    assert ALLOWED_ROW_KEYS <= set(row)
    # https in production; the test settings use a localhost site URL.
    assert row["admin_edit_url"].endswith(f"/he/admin/producers/{row['id']}/edit")
    assert "phone" not in row and "email" not in row


def test_the_card_reads_only_allowed_row_keys_and_no_contact_data():
    html = mcp_apps_admin.QUEUE_HTML
    reads = set(re.findall(r"\bb\.([a-z_]+)", html))
    assert reads and reads <= ALLOWED_ROW_KEYS, reads - ALLOWED_ROW_KEYS
    # No property read or index of a contact field, anywhere in the page.
    assert not re.search(
        r"[.\[][\"']?(phone|email|contact_email|whatsapp|instagram)\b", html
    )
    assert "contact_email" not in html and "mailto:" not in html and "tel:" not in html


def test_the_card_is_read_only():
    html = mcp_apps_admin.QUEUE_HTML
    for forbidden in ("<button", "<form", "<input", "<textarea", "<select"):
        assert forbidden not in html, forbidden
    for forbidden in ("fetch(", "XMLHttpRequest", "innerHTML", "tools/call"):
        assert forbidden not in html, forbidden
    # The one request the page makes of its host: open the edit page.
    assert set(re.findall(r'request\("([a-z/-]+)"', html)) == {
        "ui/initialize",
        "ui/open-link",
    }


def test_the_card_uses_logical_css_and_the_brand_colours():
    html = mcp_apps_admin.QUEUE_HTML
    assert not re.search(
        r"(margin|padding|border)-(left|right)|\b(left|right)\s*:|text-align\s*:\s*(left|right)",
        html,
    )
    assert "#2e6853" in html and "#F5F0E8" in html


@pytest.mark.parametrize("key", sorted(mcp_apps_admin.LABEL_KEYS))
def test_every_admin_label_is_an_existing_he_json_value(key):
    node = HE
    for part in mcp_apps_admin.LABEL_KEYS[key].split("."):
        node = node[part]
    assert mcp_apps_admin.LABELS[key] == node


def test_every_label_the_page_uses_is_defined():
    used = set(re.findall(r"\bL\.([a-z_]+)", mcp_apps_admin.QUEUE_HTML))
    assert used
    assert used <= set(mcp_apps_admin.LABELS), used - set(mcp_apps_admin.LABELS)
    assert "__LABELS__" not in mcp_apps_admin.QUEUE_HTML


def test_every_missing_code_has_a_label():
    from app.services import submission_gate as gate

    codes = {
        gate.MISSING_IMAGE,
        gate.MISSING_PRODUCT,
        gate.MISSING_CATEGORY,
        gate.MISSING_LOCATION,
        gate.MISSING_PHONE_VERIFIED,
        gate.MISSING_EMAIL_VERIFIED,
        gate.ORGANIZER_MISSING_DESCRIPTION,
        gate.ORGANIZER_MISSING_EVENT,
    }
    assert {f"missing_{c}" for c in codes} <= set(mcp_apps_admin.LABELS)
