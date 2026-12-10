"""MEH-4548: search_businesses on the public MCP server pages by cursor, like
GET /producers (#6270). A cursor pins the walk to the moment of page 1, so a
business that joins mid-walk does not push a row from one page onto the next.
`offset` keeps working as before."""

from tests.test_meh2109_cursor_paging import _seed
from tests.conftest import make_producer


def _call(client, arguments):
    reply = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": "search_businesses", "arguments": arguments},
        },
    ).json()["result"]
    return reply


def _names(result):
    return [r["name"] for r in result["structuredContent"]["results"]]


def test_walking_by_cursor_sees_every_business_once_while_one_joins(client, db):
    _seed(db, 5)
    page = _call(client, {"limit": 2})
    seen = _names(page)
    make_producer(db, name="עסק חדש שהצטרף")
    db.commit()
    while page["structuredContent"]["next_cursor"]:
        page = _call(
            client, {"limit": 2, "cursor": page["structuredContent"]["next_cursor"]}
        )
        assert page["isError"] is False
        seen += _names(page)
    assert sorted(seen) == sorted(f"עסק מספר {i:02d}" for i in range(5))


def test_control_offset_still_works_and_shows_the_repeat(client, db):
    _seed(db, 5)
    first = _call(client, {"limit": 2})
    assert first["structuredContent"]["next_offset"] == 2
    make_producer(db, name="עסק חדש שהצטרף")
    db.commit()
    second = _call(client, {"limit": 2, "offset": 2})
    assert second["isError"] is False
    assert set(_names(first)) & set(_names(second))


def test_the_last_page_names_no_cursor(client, db):
    _seed(db, 2)
    page = _call(client, {"limit": 5})
    assert page["structuredContent"]["next_cursor"] is None
    assert page["structuredContent"]["next_offset"] is None


def test_a_broken_cursor_is_a_tool_error_not_a_crash(client, db):
    page = _call(client, {"cursor": "not-a-cursor"})
    assert page["isError"] is True
    text = page["content"][0]["text"]
    assert "cursor" in text
    assert "Unknown argument" not in text


def test_cursor_and_offset_together_are_refused(client, db):
    _seed(db, 3)
    cursor = _call(client, {"limit": 1})["structuredContent"]["next_cursor"]
    page = _call(client, {"cursor": cursor, "offset": 1})
    assert page["isError"] is True
    assert "not both" in page["content"][0]["text"]


def test_the_tool_schema_offers_the_cursor(client):
    tools = client.post(
        "/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
    ).json()["result"]["tools"]
    search = next(t for t in tools if t["name"] == "search_businesses")
    assert "cursor" in search["inputSchema"]["properties"]
    assert "next_cursor" in search["outputSchema"]["properties"]
