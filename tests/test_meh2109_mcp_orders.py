"""MEH-2109: the public MCP server's two order tools — the order menu and the
price quote — through the real /mcp route, as an MCP client reads them.

The menu must say no, and nothing else, for every business the order sheet
says no to; the quote must be the same number the site's quote route gives,
and refuse in Hebrew what that route refuses.
"""

import json
import uuid
from datetime import datetime, time

import pytest

from app.config import settings
from app.models.catalog import ProductVariant
from app.models.models import Product
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services import mcp_orders
from app.services.mcp_business_out import price_span
from app.services.mcp_directory import site_url
from tests.conftest import add_main_address, make_producer

MON = 1  # 0 = Sunday, as in producers.order_window
# Sunday 15/11/2026 10:00 Israel (UTC+2): Monday's 10:00–12:00 window is ahead.
NOW = datetime(2026, 11, 15, 8, 0)


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    monkeypatch.setattr(mcp_orders, "utc_now", lambda: NOW)


def _call(client, name, arguments):
    body = {
        "jsonrpc": "2.0",
        "id": 7,
        "method": "tools/call",
        "params": {"name": name, "arguments": arguments},
    }
    resp = client.post("/mcp", json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()["result"]


def _ok(client, name, arguments):
    result = _call(client, name, arguments)
    assert result["isError"] is False, result["content"][0]["text"]
    return result["structuredContent"]


def _shop(db, *, enabled=True, business_id_number="512345679", min_order=None):
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}")
    producer.slug = f"bakery-{uuid.uuid4().hex[:6]}"
    challah = Product(producer_id=producer.id, name="חלה", price_min=28, price_max=28)
    db.add_all(
        [
            challah,
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=MON,
                start_time=time(10),
                end_time=time(12),
                fulfilment="pickup",
            ),
            ProducerOrderSettings(
                producer_id=producer.id,
                enabled=enabled,
                business_id_number=business_id_number,
                lead_time_hours=0,
                min_order_agorot=min_order,
            ),
        ]
    )
    add_main_address(db, producer, commit=False)  # MEH-4561: where pickup happens
    db.commit()
    db.refresh(challah)
    return producer, challah


def test_tools_list_has_both_order_tools_read_only(client):
    resp = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    tools = {t["name"]: t for t in resp.json()["result"]["tools"]}
    for name in ("get_order_menu", "quote_order"):
        hints = tools[name]["annotations"]
        assert hints["readOnlyHint"] is True and hints["destructiveHint"] is False


def test_menu_of_a_business_that_takes_orders(client, db, flag_on):
    producer, challah = _shop(db)
    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    assert menu["takes_orders"] is True
    assert menu["url"].endswith(f"/{producer.slug}")
    assert [(p["id"], p["name"], p["price_ils"]) for p in menu["products"]] == [
        (str(challah.id), "חלה", 28.0)
    ]
    # Monday 16/11 10:00 and 11:00 Israel time, pickup.
    assert [s["start"] for s in menu["slots"]][:2] == [
        "2026-11-16T10:00+02:00",
        "2026-11-16T11:00+02:00",
    ]
    assert {s["fulfilment"] for s in menu["slots"]} == {"pickup"}
    # What a buyer is shown before ordering on the order sheet (§14ג).
    # MEH-4467: the number can be the owner's ID number; it stays on the site.
    assert "512345679" not in json.dumps(menu, default=str)


@pytest.mark.parametrize(
    "shop_kwargs",
    [
        {"enabled": False},
        {"business_id_number": None},
    ],
    ids=["ordering-switched-off", "no-business-number"],
)
def test_menu_says_only_no_when_the_order_sheet_says_no(
    client, db, flag_on, shop_kwargs
):
    producer, _ = _shop(db, **shop_kwargs)
    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    assert menu == {
        "business": producer.name,
        "url": menu["url"],
        "takes_orders": False,
    }


def test_menu_says_no_while_the_feature_is_off(client, db, monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    producer, _ = _shop(db)
    assert (
        _ok(client, "get_order_menu", {"slug": producer.slug})["takes_orders"] is False
    )


def test_quote_equals_the_sites_quote_route(client, db, flag_on):
    producer, challah = _shop(db)
    items = [{"product_id": str(challah.id), "qty": 3}]
    quote = _ok(
        client,
        "quote_order",
        {"slug": producer.slug, "items": items, "fulfilment": "pickup"},
    )
    site = client.post(
        "/product-orders/quote",
        json={"producer_id": str(producer.id), "items": items, "fulfilment": "pickup"},
    )
    assert site.status_code == 200, site.text
    assert quote["total_ils"] == 84.0
    assert quote["total_ils"] * 100 == site.json()["total_agorot"]
    assert quote["delivery_fee_ils"] == 0.0


def test_quote_refuses_in_hebrew_below_the_minimum(client, db, flag_on):
    producer, challah = _shop(db, min_order=10_000)
    result = _call(
        client,
        "quote_order",
        {
            "slug": producer.slug,
            "items": [{"product_id": str(challah.id), "qty": 1}],
            "fulfilment": "pickup",
        },
    )
    assert result["isError"] is True
    text = result["content"][0]["text"]
    assert any("֐" <= ch <= "׿" for ch in text), text


def test_quote_refuses_a_business_that_takes_no_orders(client, db, flag_on):
    producer, challah = _shop(db, enabled=False)
    result = _call(
        client,
        "quote_order",
        {
            "slug": producer.slug,
            "items": [{"product_id": str(challah.id), "qty": 1}],
            "fulfilment": "pickup",
        },
    )
    assert result["isError"] is True


def test_quote_refuses_an_id_that_is_not_from_the_menu(client, db, flag_on):
    producer, _ = _shop(db)
    result = _call(
        client,
        "quote_order",
        {
            "slug": producer.slug,
            "items": [{"product_id": "abc", "qty": 1}],
            "fulfilment": "pickup",
        },
    )
    assert result["isError"] is True
    assert "get_order_menu" in result["content"][0]["text"]


def test_quote_refusal_from_the_schema_is_bare_hebrew(client, db, flag_on):
    """Delivery with no city is refused by OrderQuoteIn's validator; the tool
    gives the Hebrew reason alone, as the site route does, not pydantic's
    «Value error, …» wrapper."""
    producer, challah = _shop(db)
    result = _call(
        client,
        "quote_order",
        {
            "slug": producer.slug,
            "items": [{"product_id": str(challah.id), "qty": 1}],
            "fulfilment": "delivery",
        },
    )
    assert result["isError"] is True
    reason = json.loads(result["content"][0]["text"])["error"]
    assert reason == "למשלוח צריך לבחור עיר", reason


@pytest.fixture
def site_orders_on(monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _found(client, producer):
    results = _ok(client, "search_businesses", {"limit": 20})["results"]
    return next(r for r in results if r["slug"] == producer.slug)


def test_search_and_business_say_which_business_takes_orders(
    client, db, site_orders_on
):
    """08/12: an assistant read sells_on_site (a walk-in store) as «takes
    orders» and told the user no business takes orders. The search result and
    the business card now carry the order sheet's own answer."""
    taker, _ = _shop(db)
    closed, _ = _shop(db, enabled=False)
    assert _found(client, taker)["takes_orders"] is True
    assert _found(client, closed)["takes_orders"] is False
    one = _ok(client, "get_business", {"slug": taker.slug})
    assert one["takes_orders"] is True
    assert _ok(client, "get_business", {"slug": closed.slug})["takes_orders"] is False


def test_takes_orders_is_false_while_the_site_flag_is_off(client, db, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    taker, _ = _shop(db)
    assert _found(client, taker)["takes_orders"] is False
    assert _ok(client, "get_business", {"slug": taker.slug})["takes_orders"] is False


def test_quote_hands_out_the_cart_link_of_the_business_page(client, db, flag_on):
    """The quote carries the link that opens the business page with this cart
    filled (frontend/lib/order-link.js reads `?cart=<product>[~<variant>]:<qty>`),
    so the buyer can send it on the site with the time she picks."""
    producer, challah = _shop(db)
    quote = _ok(
        client,
        "quote_order",
        {
            "slug": producer.slug,
            "items": [{"product_id": str(challah.id).upper(), "qty": 3}],
            "fulfilment": "pickup",
        },
    )
    assert quote["cart_url"] == site_url(f"{producer.slug}?cart={challah.id}:3")


def test_cart_link_names_a_variant_after_a_tilde():
    product, variant = uuid.uuid4(), uuid.uuid4()
    url = mcp_orders.cart_link(
        "https://mehamakor.co.il/x",
        [
            {"product_id": product, "variant_id": variant, "qty": 2},
            {"product_id": product, "qty": 1},
        ],
    )
    assert url == f"https://mehamakor.co.il/x?cart={product}~{variant}:2,{product}:1"


def test_cart_link_carries_a_dishs_add_ons(flag_on):
    # MEH-4467 (handover bug 11): the link is the cart's own line key
    # (frontend/lib/product-variants.js lineKey), so a dish keeps its add-ons.
    product, variant = uuid.uuid4(), uuid.uuid4()
    one, two = sorted([uuid.uuid4(), uuid.uuid4()], key=str)
    url = mcp_orders.cart_link(
        "https://mehamakor.co.il/x",
        [
            {"product_id": product, "option_ids": [two, one, one], "qty": 1},
            {
                "product_id": product,
                "variant_id": variant,
                "option_ids": [one],
                "qty": 2,
            },
            {"product_id": product, "option_ids": [], "qty": 3},
        ],
    )
    assert url == (
        f"https://mehamakor.co.il/x?cart={product}~~{one}.{one}.{two}:1,"
        f"{product}~{variant}~{one}:2,{product}:3"
    )


def test_a_product_sold_in_sizes_shows_its_dearest_size(flag_on, client, db):
    """24/12/2026, live: yamit-desserts sells a box at 55 and a bigger one at 75,
    and both tools told the assistant the highest price is 55."""
    producer, box = _shop(db)
    box.price_min = box.price_max = 55
    big = ProductVariant(name="קופסה 10-12 יחידות", price_agorot=7500, position=1)
    box.variants = [
        ProductVariant(name="קופסה 6-8 יחידות", price_agorot=5500, position=0),
        big,
    ]
    db.commit()

    def prices():
        [row] = _ok(client, "get_order_menu", {"slug": producer.slug})["products"]
        [page] = _ok(client, "get_business", {"slug": producer.slug})["products"]
        return (
            (row["price_ils"], row["price_max_ils"]),
            (page["price"]["min"], page["price"]["max"]),
        )

    assert prices() == ((55, 75), (55, 75))
    big.in_stock = False
    db.commit()
    assert prices() == ((55, 55), (55, 55))


@pytest.mark.parametrize(
    "low, high, sizes, expected",
    [
        (28, 28, [], (28, 28)),
        (49, 300, [], (49, 300)),
        (50, 60, [(None, True), (None, True)], (50, 60)),
        (50, 50, [(None, True), (80, True)], (50, 80)),
        (50, 50, [(60, False), (80, False)], (60, 80)),
        (None, None, [(None, True), (80, True)], (80, None)),
        (None, None, [(None, True)], None),
        (None, None, [], None),
    ],
)
def test_price_span(low, high, sizes, expected):
    assert price_span(low, high, sizes) == expected


def test_a_range_stays_a_range_when_its_sizes_have_no_price(flag_on, client, db):
    producer, box = _shop(db)
    box.price_min, box.price_max = 40, 60
    box.variants = [
        ProductVariant(name="רגיל", position=0),
        ProductVariant(name="חריף", position=1),
    ]
    db.commit()
    [row] = _ok(client, "get_order_menu", {"slug": producer.slug})["products"]
    assert (row["price_ils"], row["price_max_ils"]) == (40, 60)


def test_menu_shows_the_sale_price_and_the_regular_one(client, db, flag_on):
    """An AI agent quotes what the order is charged, and can say «במקום»."""
    from datetime import timedelta

    from app.utils.clock import utc_now

    producer, challah = _shop(db)
    challah.sale_price_agorot = 2200
    challah.sale_started_at = utc_now() - timedelta(days=1)
    challah.sale_ends_at = utc_now() + timedelta(days=5)
    db.commit()
    menu = _ok(client, "get_order_menu", {"slug": producer.slug})
    (row,) = menu["products"]
    assert (row["price_ils"], row["instead_of_ils"]) == (22.0, 28.0)
