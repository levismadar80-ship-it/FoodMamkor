"""08/12/2026 (MEH-2109): every MCP tool tells the app what each field it
returns means (outputSchema, services/mcp_output_docs.py).

An assistant read `sells_on_site` (a walk-in store) as "takes orders" and told
the user no business takes orders, when five did. The conftest fixture
`_mcp_fields_documented` fails any test whose tool call returns a field with
no description; these tests check what tools/list sends, and the order menu
that takes orders but has no open time.
"""

import pytest

from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services.mcp_customer_tools import CUSTOMER_SERVER
from app.services.mcp_owner_tools import OWNER_SERVER
from app.services.mcp_protocol import PUBLIC_SERVER
from app.services.mcp_sdk import listed_tools
from tests.test_meh2109_mcp_orders import _ok, _shop, flag_on  # noqa: F401

SERVERS = {
    "public": PUBLIC_SERVER,
    "customer": CUSTOMER_SERVER,
    "owner": OWNER_SERVER,
}


def _descriptions(schema):
    for name, prop in (schema.get("properties") or {}).items():
        yield name, prop.get("description")
        yield from _descriptions(prop)
        if "items" in prop:
            yield from _descriptions(prop["items"])


@pytest.mark.parametrize("server_name", sorted(SERVERS))
def test_every_tool_lists_a_described_output_schema(server_name):
    tools = listed_tools(SERVERS[server_name])
    assert tools
    for tool in tools:
        schema = tool.output_schema
        assert schema is not None, tool.name
        assert schema["type"] == "object"
        fields = list(_descriptions(schema))
        assert fields, tool.name
        blank = [name for name, text in fields if not text]
        assert blank == [], f"{tool.name}: {blank}"


def test_search_result_names_the_walk_in_store_and_says_what_it_is():
    tool = next(t for t in listed_tools(PUBLIC_SERVER) if t.name == "search_businesses")
    card = tool.output_schema["properties"]["results"]["items"]["properties"]
    assert "ordering on Mehamakor" in card["walk_in_store"]["description"]
    assert "get_order_menu" in card["takes_orders"]["description"]


def test_menu_that_takes_orders_but_has_no_open_time_says_it_cannot_order(
    client,
    db,
    flag_on,  # noqa: F811
):
    producer, _ = _shop(db)
    db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).delete()
    db.commit()
    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    assert menu["takes_orders"] is True
    assert menu["slots"] == []
    assert menu["can_order_now"] is False
    assert "no open pickup or delivery time" in menu["why_not"]


def test_menu_with_an_open_time_can_order_now(client, db, flag_on):  # noqa: F811
    producer, _ = _shop(db)
    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    assert menu["slots"]
    assert menu["can_order_now"] is True
    assert menu["why_not"] is None


def test_menu_with_no_open_time_points_to_a_personal_request_when_taken(
    client,
    db,
    flag_on,  # noqa: F811
):
    producer, _ = _shop(db)
    db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).delete()
    db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).update(
        {"custom_requests": True, "custom_lead_days": 3}
    )
    db.commit()
    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    assert menu["can_order_now"] is False
    assert menu["custom_request_days_ahead"] == 3
    assert "personal requests" in menu["why_not"]
    assert "at least 3 days ahead" in menu["why_not"]


def test_menu_says_no_personal_request_when_the_switch_is_off(
    client,
    db,
    flag_on,  # noqa: F811
):
    producer, _ = _shop(db)
    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    assert menu["custom_request_days_ahead"] is None


def test_search_pages_with_next_offset_until_every_business_is_seen(client, db):
    """08/12: search returned at most 20 of 29 with no next page, so an agent
    never saw 9 businesses a visitor sees on /producers."""
    from tests.conftest import make_producer

    made = {make_producer(db, name=f"משק דפדוף {i}").id for i in range(3)}
    db.commit()
    first = _ok(client, "search_businesses", {"query": "משק דפדוף", "limit": 2})
    assert first["total"] == 3
    assert first["next_offset"] == 2
    second = _ok(
        client,
        "search_businesses",
        {"query": "משק דפדוף", "limit": 2, "offset": first["next_offset"]},
    )
    assert second["returned"] == 1
    assert second["next_offset"] is None
    seen = {r["name"] for r in first["results"] + second["results"]}
    assert len(seen) == len(made)


def test_search_refuses_a_negative_offset(client):
    from tests.test_meh2109_mcp_orders import _call

    result = _call(client, "search_businesses", {"offset": -1})
    assert result["isError"] is True


ALL_SERVERS = (PUBLIC_SERVER, CUSTOMER_SERVER, OWNER_SERVER)


def test_every_list_tool_pages_with_offset_and_next_offset():
    """08/12: a list capped at 20 with no next page hid businesses from an
    agent. Every tool that takes a limit also takes an offset and answers
    next_offset (services/mcp_paging.py)."""
    from app.services.mcp_output_docs import OUTPUT_DOCS

    checked = []
    for server in ALL_SERVERS:
        for tool in listed_tools(server):
            props = tool.input_schema.get("properties", {})
            if "limit" not in props:
                continue
            checked.append(tool.name)
            assert "offset" in props, f"{tool.name} has a limit but no offset"
            assert "next_offset" in OUTPUT_DOCS[tool.name], tool.name
    assert len(checked) >= 8, checked  # control: the walk found the list tools


def _yes_no_fields(value, prefix=""):
    if isinstance(value, dict):
        for key, item in value.items():
            yield from _yes_no_fields(item, f"{prefix}{key}.")
    elif isinstance(value, bool):
        yield prefix[:-1]


def test_every_yes_no_fact_has_an_agent_question(client, db, flag_on):  # noqa: F811
    """08/12 (Sapir: the questions stay up to date): a new yes/no field in
    get_business or get_order_menu needs a question in
    scripts/mcp/agent_questions.py, or a reason in its NOT_ASKED."""
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "scripts/mcp/agent_questions.py"
    spec = importlib.util.spec_from_file_location("agent_questions", path)
    assert spec and spec.loader
    questions = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(questions)
    covered = {f"{q.tool}:{q.field}" for q in questions.QUESTIONS}
    covered |= set(questions.NOT_ASKED)

    producer, _ = _shop(db)
    seen = set()
    for tool in ("get_business", "get_order_menu"):
        result = _ok(client, tool, {"slug": producer.slug})
        seen |= {f"{tool}:{field}" for field in _yes_no_fields(result)}
    assert "get_order_menu:takes_orders" in seen  # control: the walk read results
    missing = sorted(seen - covered)
    assert not missing, f"yes/no fields with no agent question: {missing}"
