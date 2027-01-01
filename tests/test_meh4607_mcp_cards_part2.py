"""11/12/2026 (MEH-4607, part 2): more tools draw cards in an AI chat.

The event, experience, group-buy and rescue-bag searches and the order menu
now point at the same view as the business tools, and the business card shows
an order button, kashrut, grass-fed and free-delivery chips, the category and
where it delivers. These tests read the tools through the real /mcp route and
what the view page holds.
"""

import json
from pathlib import Path

import pytest

from app.market import MARKET
from app.models import DeliveryArea
from app.services import mcp_apps
from tests.conftest import make_producer

VIEW = "ui://mehamakor/businesses.html"


def _rpc(client, method, params=None):
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
    resp = client.post("/mcp", json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]


@pytest.mark.parametrize(
    "name",
    [
        "search_events",
        "search_experiences",
        "search_group_buys",
        "search_rescue_bags",
        "get_order_menu",
    ],
)
def test_the_new_tools_point_at_the_one_view(client, name):
    tools = {t["name"]: t for t in _rpc(client, "tools/list")["tools"]}
    assert tools[name]["_meta"]["ui"]["resourceUri"] == VIEW


def test_recipes_and_quotes_stay_plain_json(client):
    # A recipe list and a price quote have no card yet: the host shows text.
    tools = {t["name"]: t for t in _rpc(client, "tools/list")["tools"]}
    for name in ("search_recipes", "quote_order"):
        assert "ui" not in (tools[name].get("_meta") or {}), name


def test_still_one_view_for_every_tool(client):
    listed = _rpc(client, "resources/list")["resources"]
    assert [r["uri"] for r in listed] == [VIEW]


def test_get_business_counts_every_delivery_town(client, db):
    producer = make_producer(db, name="חוות הניסוי")
    producer.slug = "havat-areas"
    producer.offers_delivery = True
    for city in ("חיפה", "טבעון", "עכו", "נהריה", "חיפה"):
        db.add(DeliveryArea(producer_id=producer.id, city=city))
    db.commit()
    result = _rpc(
        client,
        "tools/call",
        {"name": "get_business", "arguments": {"slug": producer.slug}},
    )
    assert result["isError"] is False, result
    delivery = result["structuredContent"]["delivery"]
    # Each town once, and the count beside the list.
    assert delivery["areas"] == sorted({"חיפה", "טבעון", "עכו", "נהריה"})
    assert delivery["areas_total"] == 4


def test_the_view_writes_money_and_time_for_the_market():
    html = mcp_apps.RESULTS_HTML
    assert "__MARKET__" not in html
    market = json.dumps(
        {
            "locale": MARKET.locale,
            "tz": MARKET.time_zone,
            "symbol": MARKET.currency_symbol,
            # MEH-4190: the photo host of the result cards (r2_image_url).
            "img": f"https://img.{MARKET.site_domain}/",
        },
        ensure_ascii=False,
    )
    assert f"var M = {market};" in html
    # The page itself names no locale, zone or currency: market.py does.
    source = mcp_apps._HTML
    for literal in (MARKET.locale, MARKET.time_zone, MARKET.currency_symbol, "\\u20aa"):
        assert literal not in source, literal


def test_the_view_has_a_card_for_each_new_kind():
    html = mcp_apps.RESULTS_HTML
    # Each list goes by the page its "more" link opens.
    for kind in ("events:", "experiences:", '"group-buys":', "rescue:"):
        assert kind in html, kind
    for helper in ("renderMenu", "renderActivities", "orderCta"):
        assert helper in html, helper


def test_the_view_never_fetches_or_writes_html():
    html = mcp_apps._HTML
    for banned in ("fetch(", "innerHTML", "XMLHttpRequest", "eval("):
        assert banned not in html, banned


@pytest.mark.parametrize(
    ("key", "text"),
    [
        ("order", "להזמנה"),
        ("order_site", "להזמנה באתר של בית העסק"),
        ("order_form", "להזמנה בטופס של בית העסק"),
        ("kosher", "כשרות מאומתת"),
        ("free", "כניסה חופשית"),
        ("on_request", "מחיר בפנייה"),
        ("sold_out", "אזל כרגע"),
    ],
)
def test_the_card_words_are_the_sites(key, text):
    # The he.json check (test_meh2109_mcp_apps) proves each is the site's word;
    # this pins the few that decide what a reader does next.
    assert mcp_apps.LABELS[key] == text


@pytest.mark.parametrize(
    ("module", "fields"),
    [
        (
            "mcp_activities",
            (
                "start_time",
                "end_time",
                "price_on_request",
                "price_per_person_ils",
                "upcoming_dates",
                "by_arrangement",
                "duration_minutes",
                "participants",
                "price_per_unit",
                "deadline",
                "worth",
                "pickup",
            ),
        ),
        (
            "mcp_orders",
            ("can_order_now", "min_order_ils", "price_max_ils", "in_stock", "slots"),
        ),
        ("mcp_directory", ("areas_total", "short_description", "products_total")),
    ],
)
def test_every_field_the_view_reads_is_one_the_tools_return(module, fields):
    # The view and the row builders name the same fields: a rename on one
    # side fails here instead of leaving an empty line on the card.
    source = (Path(mcp_apps.__file__).with_name(f"{module}.py")).read_text()
    view = mcp_apps._HTML
    for field in fields:
        assert f'"{field}"' in source, (module, field)
        assert field in view, field


def test_an_error_still_ends_the_loading_cards():
    # An error result has no structuredContent; the skeleton must not stay.
    view = mcp_apps._HTML
    start = view.index("function render(data){")
    assert view.index("clear();", start) < view.index("return;", start)
