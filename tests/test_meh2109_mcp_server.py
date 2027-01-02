"""MEH-2109: the public read-only MCP server (POST /mcp).

Behaviour only: every test speaks JSON-RPC to the real route and reads what
an MCP client would read back.
"""

from app.config import settings
from app.models import Product
from tests.conftest import make_category, make_producer

INIT = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "pytest", "version": "0"},
    },
}


def _with_slug(db, producer, slug):
    producer.slug = slug
    db.commit()
    return producer


def _rpc(client, method, params=None, msg_id=7):
    body = {"jsonrpc": "2.0", "id": msg_id, "method": method}
    if params is not None:
        body["params"] = params
    resp = client.post("/mcp", json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _call(client, name, arguments=None):
    reply = _rpc(client, "tools/call", {"name": name, "arguments": arguments or {}})
    return reply["result"]


def test_initialize_echoes_a_supported_version_and_names_the_server(client):
    resp = client.post("/mcp", json=INIT)
    assert resp.status_code == 200
    result = resp.json()["result"]
    assert result["protocolVersion"] == "2025-06-18"
    assert result["serverInfo"]["name"] == "mehamakor"
    # MEH-2109 phase 2: resources serve the MCP Apps view (mcp_apps.py).
    assert result["capabilities"] == {
        "tools": {"listChanged": False},
        "resources": {"listChanged": False, "subscribe": False},
        # mcp 2.4 says by itself that the server has views (mcp_apps.py).
        "extensions": {
            "io.modelcontextprotocol/ui": {"mimeTypes": ["text/html;profile=mcp-app"]}
        },
    }


def test_initialize_with_an_unknown_version_answers_the_newest(client):
    params = {**INIT["params"], "protocolVersion": "1999-01-01"}
    reply = _rpc(client, "initialize", params)
    assert reply["result"]["protocolVersion"] == "2025-11-25"


def test_tools_list_names_exactly_the_read_only_tools(client):
    tools = _rpc(client, "tools/list")["result"]["tools"]
    assert sorted(t["name"] for t in tools) == [
        "get_business",
        # MEH-2109 (04/12): order menu and quote, tests/test_meh2109_mcp_orders.py
        "get_order_menu",
        # MEH-4821: tests/test_meh4821_site_info_tool.py
        "get_site_info",
        "list_categories",
        "quote_order",
        "search_businesses",
        # MEH-2109 (03/12): the activity tools, tests/test_meh2109_mcp_activities.py
        "search_events",
        "search_experiences",
        "search_group_buys",
        "search_recipes",
        "search_rescue_bags",
    ]
    assert all(t["annotations"]["readOnlyHint"] is True for t in tools)


def test_search_returns_approved_business_with_its_page_url(client, db):
    cat = make_category(db, name="גבינות")
    _with_slug(
        db, make_producer(db, name="מחלבת ההר", city="חיפה", category=cat), "har-dairy"
    )
    result = _call(client, "search_businesses", {"query": "מחלבת"})
    assert result["isError"] is False
    found = result["structuredContent"]["results"]
    assert [r["name"] for r in found] == ["מחלבת ההר"]
    assert found[0]["url"] == settings.frontend_url.rstrip("/") + "/har-dairy"
    assert found[0]["categories"] == ["גבינות"]
    # The same payload is in the text block for clients without structuredContent.
    assert "מחלבת ההר" in result["content"][0]["text"]


def test_search_never_returns_a_pending_or_test_business(client, db):
    make_producer(db, name="מחלבת מאושרת")
    make_producer(db, name="מחלבת ממתינה", status="pending")
    hidden = make_producer(db, name="מחלבת בדיקה")
    hidden.is_test = True
    organizer = make_producer(db, name="מחלבת מארגנת")
    organizer.kind = "organizer"
    db.commit()
    names = [
        r["name"]
        for r in _call(client, "search_businesses", {"query": "מחלבת"})[
            "structuredContent"
        ]["results"]
    ]
    assert names == ["מחלבת מאושרת"]


def test_search_by_category_name_filters_and_unknown_category_is_a_tool_error(
    client, db
):
    cheese = make_category(db, name="גבינות")
    bread = make_category(db, name="מאפים")
    make_producer(db, name="מחלבה", category=cheese)
    make_producer(db, name="מאפייה", category=bread)
    found = _call(client, "search_businesses", {"category": "מאפים"})[
        "structuredContent"
    ]
    assert [r["name"] for r in found["results"]] == ["מאפייה"]

    bad = _call(client, "search_businesses", {"category": "אין כזה"})
    assert bad["isError"] is True
    assert "list_categories" in bad["content"][0]["text"]


def test_search_by_region_word_keeps_its_towns_only(client, db):
    make_producer(db, name="משק בצפת", city="צפת")
    make_producer(db, name="משק בתל אביב", city="תל אביב")
    found = _call(client, "search_businesses", {"region": "הצפון"})["structuredContent"]
    assert [r["name"] for r in found["results"]] == ["משק בצפת"]

    bad = _call(client, "search_businesses", {"region": "אטלנטיס"})
    assert bad["isError"] is True
    assert "הנגב" in bad["content"][0]["text"]


def test_an_unknown_argument_is_a_tool_error_not_silently_dropped(client):
    bad = _call(client, "search_businesses", {"area": "הצפון"})
    assert bad["isError"] is True
    assert "area" in bad["content"][0]["text"]


def test_search_rejects_a_weekday_outside_the_hebrew_list(client):
    bad = _call(client, "search_businesses", {"delivery_day": "Monday"})
    assert bad["isError"] is True
    assert "ראשון" in bad["content"][0]["text"]


def test_search_returns_at_most_twenty_and_refuses_more(client, db):
    # Core hardening (04/12): the schema's maximum is checked before the
    # handler, so 500 is a tool error the model corrects, not a silent clamp.
    for i in range(22):
        make_producer(db, name=f"עסק {i}")
    found = _call(client, "search_businesses", {"limit": 20})["structuredContent"]
    assert found["total"] == 22
    assert found["returned"] == 20
    too_many = _call(client, "search_businesses", {"limit": 500})
    assert too_many["isError"] is True
    assert "limit" in too_many["content"][0]["text"]


def test_get_business_returns_products_and_contact(client, db):
    producer = _with_slug(db, make_producer(db, name="פתפותים"), "pitputim")
    db.add(
        Product(
            producer_id=producer.id,
            name="לחם כוסמין",
            price_min=32,
            price_max=32,
            price_unit="unit",
        )
    )
    db.commit()
    result = _call(client, "get_business", {"slug": producer.slug})
    assert result["isError"] is False
    data = result["structuredContent"]
    assert data["name"] == "פתפותים"
    assert data["products"][0]["name"] == "לחם כוסמין"
    assert data["products"][0]["price"]["min"] == 32
    assert (
        data["contact"]["page"]
        == data["url"]
        == settings.frontend_url.rstrip("/") + "/pitputim"
    )


def test_get_business_unknown_pending_or_test_slug_is_a_tool_error(client, db):
    pending = _with_slug(
        db, make_producer(db, name="ממתין", status="pending"), "waiting"
    )
    test_row = _with_slug(db, make_producer(db, name="בדיקה"), "test-row")
    test_row.is_test = True
    db.commit()
    for slug in ("no-such-business", pending.slug, test_row.slug):
        result = _call(client, "get_business", {"slug": slug})
        assert result["isError"] is True, slug
        assert "structuredContent" not in result


def test_list_categories_lists_every_category(client, db):
    make_category(db, name="דבש")
    names = [
        c["name"]
        for c in _call(client, "list_categories")["structuredContent"]["categories"]
    ]
    assert "דבש" in names


def test_notification_is_accepted_without_a_body(client):
    resp = client.post(
        "/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"}
    )
    assert resp.status_code == 202
    assert resp.content == b""


def test_malformed_json_is_a_parse_error(client):
    resp = client.post(
        "/mcp", content=b"{not json", headers={"content-type": "application/json"}
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == -32700


def test_unknown_method_and_unknown_tool_are_json_rpc_errors(client):
    # resources/* answer since the MCP Apps view (MEH-2109); prompts do not.
    assert _rpc(client, "prompts/list")["error"]["code"] == -32601
    assert (
        _rpc(client, "tools/call", {"name": "delete_everything"})["error"]["code"]
        == -32602
    )


def test_a_client_response_is_accepted_without_a_body(client):
    resp = client.post("/mcp", json={"jsonrpc": "2.0", "id": 3, "result": {}})
    assert resp.status_code == 202


def test_non_object_body_and_non_object_arguments_are_refused(client):
    resp = client.post(
        "/mcp", content=b"null", headers={"content-type": "application/json"}
    )
    # The SDK answers a body that is no JSON-RPC message with 400 and an
    # error object (since mcp 2.4: an invalid request, -32600, as JSON-RPC does).
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == -32600
    reply = _rpc(client, "tools/call", {"name": "list_categories", "arguments": [1]})
    assert reply["error"]["code"] == -32602


BIG = (
    b'{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":"' + b"a" * 70_000 + b'"}}'
)


def test_an_oversized_body_is_413_not_a_crash(client):
    resp = client.post(
        "/mcp", content=BIG, headers={"content-type": "application/json"}
    )
    assert resp.status_code == 413


def test_an_oversized_chunked_body_is_413_too(client):
    # No Content-Length: the cap counts the streamed chunks.
    def chunks():
        for start in range(0, len(BIG), 8192):
            yield BIG[start : start + 8192]

    resp = client.post(
        "/mcp", content=chunks(), headers={"content-type": "application/json"}
    )
    assert resp.status_code == 413


def test_initialize_can_negotiate_the_oldest_version_the_sdk_speaks(client):
    params = {**INIT["params"], "protocolVersion": "2024-11-05"}
    assert (
        _rpc(client, "initialize", params)["result"]["protocolVersion"] == "2024-11-05"
    )


def test_a_batch_is_refused(client):
    resp = client.post("/mcp", json=[INIT])
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == -32600  # JSON-RPC: not a valid request


def test_get_answers_405_with_allow_post(client):
    resp = client.get("/mcp")
    assert resp.status_code == 405
    assert resp.headers["allow"] == "POST"


def test_sixty_one_calls_in_a_minute_are_rate_limited(client):
    statuses = [client.post("/mcp", json=INIT).status_code for _ in range(61)]
    assert statuses[:60] == [200] * 60
    assert statuses[60] == 429
