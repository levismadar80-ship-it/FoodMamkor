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
