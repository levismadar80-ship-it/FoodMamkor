"""MEH-4821 (Sapir 01/01/2027): every place that states a fact gives one answer.

Four places kept an old answer after a rule was added (a sale, a date marked
closed, an opening day): each computed it from the raw field, and no test asked
two of them the same question. Here the server's places answer the cases that
frontend/__tests__/OneAnswerEverywhere.test.jsx asks the site's places.
"""

import json
import re
from datetime import datetime, time, timedelta
from pathlib import Path

import pytest

from app.models import DeliveryArea, Producer
from app.schemas.schemas import ProducerOwnerOut, ProductOut
from app.services import chat_business_context as chat
from app.services import (
    mcp_business_out,
    mcp_directory,
    mcp_orders,
    producer_detail,
    producer_listing,
    product_order_menu,
    product_sale,
)
from app.services.listing_extra_filters import price_condition
from app.schemas.product_order_buy import OrderQuoteIn
from app.services.product_order_create import order_lines
from app.services.product_order_menu_view import menu_product
from app.utils.clock import ISRAEL_TZ, israel_today
from tests.conftest import make_producer
from tests.test_product_price_order import _decimal, _stored

FIXTURES = Path(__file__).parent / "fixtures"


def _cases(name):
    rows = json.loads((FIXTURES / name).read_text(encoding="utf-8"))["cases"]
    return pytest.mark.parametrize("case", rows, ids=[row["name"] for row in rows])


def _amount(text):
    """The lowest-first amount the assistant is told, in agorot."""
    text = re.sub(r"\d+% ", "", text or "")
    found = re.search(r"\d[\d,]*(\.\d+)?", text)
    return round(float(found[0].replace(",", "")) * 100) if found else None


def _charged(db, product):
    """The lowest price an order of it is charged now, over the sizes in stock.
    `order_lines` prices the quote in the cart and the order itself."""
    sizes = [v for v in product.variants if v.in_stock]
    if product.variants and not sizes:  # every size is out: no order to price
        return min(product_sale.unit_now(product, v)[0] for v in product.variants)
    return min(
        order_lines(
            db,
            OrderQuoteIn(
                producer_id=product.producer_id,
                items=[
                    {
                        "product_id": product.id,
                        "variant_id": size.id if size else None,
                        "qty": 1,
                    }
                ],
                fulfilment="pickup",
            ),
            alcohol_licensed=False,
        )[0].unit_price_agorot
        for size in sizes or [None]
    )


@_cases("product_compare_price_cases.json")
def test_the_price_in_every_place(db, case):
    product = _stored(
        db,
        sizes=[(size["price"], size["in_stock"]) for size in case.get("sizes", [])],
        sale=(case.get("sale"), case.get("sale_percent"))
        if "sale" in case or "sale_percent" in case
        else None,
        price_min=_decimal(case["price_min"]),
        price_max=_decimal(case.get("price_max")),
        price_unit=case.get("price_unit"),
    )
    want = case["want"]
    if case["price_min"] == 0:
        want = 0  # shown, though never compared
    elif want is not None and case.get("price_unit") == "100g":
        want //= 10  # the case is written for the kilo
    shown = ProductOut.model_validate(product)
    outside = mcp_directory._product_summary(shown)["price"]
    told = {
        "the assistant": _amount(chat._price(shown)),
        "the MCP server": round(outside["min"] * 100) if outside else None,
    }
    if want is not None and "price_max" not in case:  # a range is settled at weighing
        told["an order and its quote"] = _charged(db, product)
        menu = menu_product(product)
        on_menu = [v for v in menu["variants"] if v["in_stock"]] or menu["variants"]
        told["the cart"] = min(
            (size["price_agorot"] for size in on_menu),
            default=menu["price_min_agorot"],
        )
        told["the menu of an AI app (get_order_menu)"] = round(
            mcp_orders._menu_product(menu)["price_ils"] * 100
        )
        # The unit, the price before the sale and its last day go with it.
        assert menu["price_unit"] == outside["unit"] == shown.price_unit
        on_page = shown.sale.model_dump() if shown.sale else None
        assert {
            key: (menu["sale"] or {}).get(key) for key in ("regular_agorot", "ends_at")
        } == {key: (on_page or {}).get(key) for key in ("regular_agorot", "ends_at")}
    sizes = mcp_business_out.product_extra(shown)["variants"]
    if sizes and want is not None:  # a size with no price costs the product's
        on_offer = [size for size in sizes if size["in_stock"]] or sizes
        told["the sizes, to an assistant"] = round(
            min(size["price_ils"] for size in on_offer) * 100
        )
    assert told == dict.fromkeys(told, want)

    def found_up_to(shekels):
        row = db.query(Producer.id).filter(
            Producer.id == product.producer_id, price_condition(shekels)
        )
        return row.count() == 1

    if case["want"] is None:
        assert not found_up_to(100_000)
    else:
        assert found_up_to(case["want"] / 100)
        assert not found_up_to(case["want"] / 100 - 1)


@pytest.mark.parametrize("sale", [None, (30, None)])
def test_what_more_units_cost_in_every_place(db, sale):
    """«3 ב-100» and the percent steps, silent while a sale runs."""
    deal = _stored(db, sizes=[], sale=sale, price_min=40)
    deal.multi_buy_qty, deal.multi_buy_price_agorot = 3, 10_000
    steps = _stored(db, sizes=[], sale=sale, price_min=40)
    steps.qty_discounts = [{"min_qty": 2, "percent": 5}]
    db.commit()
    for product, key, page, want in (
        (deal, "deal", "multi_buy", {"qty": 3, "price_ils": 100}),
        (steps, "quantity_discounts", "qty_discounts", [{"min_qty": 2, "percent": 5}]),
    ):
        shown = ProductOut.model_validate(product)
        told = {
            "the assistant": chat._product(product).get(key),
            "the MCP server": mcp_business_out.product_extra(shown)[key],
        }
        assert told == dict.fromkeys(told, None if sale else want)
        assert bool(getattr(shown, page)) is not bool(sale)


_OPEN = [{"open": "08:00", "close": "20:00"}]
_DAYS = "sunday monday tuesday wednesday thursday friday saturday".split()


def _business(db, case):
    today = israel_today()

    def day(key):
        return today + timedelta(days=case[key]) if key in case else None

    producer = make_producer(db, name="משק הדגמה")
    producer.slug = "demo-farm"
    producer.status = "approved"
    producer.has_physical_location = True
    producer.opening_hours = "א'-ש' 08:00-20:00"
    producer.order_window = dict.fromkeys(_DAYS, _OPEN)
    producer.special_hours = {
        (today + timedelta(days=ahead)).isoformat(): {"ranges": []}
        for ahead in case.get("closed_in_days", [])
    } | {
        (today + timedelta(days=ahead)).isoformat(): {"ranges": [], "as_usual": True}
        for ahead in case.get("as_usual_no_orders_in_days", [])
    }
    producer.opening_date = day("opening_in_days")
    producer.vacation_until = day("vacation_until_in_days")
    if producer.vacation_until:
        producer.availability_state = "on_vacation"
    producer.by_arrangement = case.get("by_arrangement", False)
    producer.extra_hours = [
        {"kind": "self_service", "always_open": True, "hours": None}
    ]
    db.commit()
    db.refresh(producer)
    return producer


@_cases("business_now_cases.json")
def test_what_a_business_is_now_in_every_place(client, db, monkeypatch, case):
    producer = _business(db, case)
    noon = datetime.combine(israel_today(), time(12), tzinfo=ISRAEL_TZ)
    monkeypatch.setattr(producer_listing, "israel_now", lambda: noon)

    told = chat.facts(producer, "", now=noon)
    walk_in = told["open_now"] and not told["visits_by_arrangement"]
    assert walk_in is case["shop_open"]
    if case.get("closed_in_days") == [0]:
        assert told["next_opening"].startswith("מחר")
    assert bool(told["extra_services_open_now"]) is case["service_open"]
    if "after_closing_opens_in_days" in case:
        ahead = case["after_closing_opens_in_days"]
        names = ["שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת", "ראשון"]
        then = names[(noon + timedelta(days=ahead)).weekday()]
        late = chat.facts(producer, "", now=noon.replace(hour=21))["next_opening"]
        assert late == f"{'מחר' if ahead == 1 else then} 08:00"

    found = client.get("/producers", params={"open_for_orders_now": True})
    assert found.status_code == 200
    assert bool(found.json()) is case["orders_open"]

    outside = mcp_directory.get_business(db, {"slug": producer.slug})
    assert outside["visits_by_arrangement"] is case.get("by_arrangement", False)
    assert bool(outside["opens_on"]) is (case.get("opening_in_days", 0) > 0)
    # The list of businesses an AI app searches says the same as the page.
    wanted = {"order_hours_open_now": True}
    now_open = mcp_directory.search_businesses(db, wanted)["results"]
    assert bool(now_open) is case["orders_open"]
    rows = mcp_directory.search_businesses(db, {})["results"]
    assert len(rows) == len(client.get("/producers").json())
    page = client.get(f"/producers/{producer.id}").json()
    soon = case.get("opening_in_days", 0) > 0
    for listed in rows:
        assert listed["opens_on"] == (page["opening_date"] if soon else None)
        assert listed["on_break_until"] == page["vacation_until"]
        assert listed["temporarily_closed"] is False


def test_a_business_that_stopped_delivering_delivers_nowhere(client, db):
    """Its town rows stay stored for the owner, and no other place says them."""
    producer = make_producer(db, name="משק הדגמה")
    producer.slug = "demo-farm"
    producer.status = "approved"
    producer.has_physical_location = True
    producer.offers_delivery = False
    producer.delivery_areas = [DeliveryArea(city="חדרה", delivery_fee=20)]
    db.commit()
    db.refresh(producer)

    assert client.get("/producers/by-slug/demo-farm").json()["delivery_areas"] == []
    assert client.get("/producers").json()[0]["delivery_areas"] == []
    outside = mcp_directory.get_business(db, {"slug": "demo-farm"})
    assert outside["delivery"]["areas"] == []
    assert "חדרה" not in json.dumps(chat.facts(producer, "חדרה")["delivery"])
    assert [a.city for a in ProducerOwnerOut.model_validate(producer).delivery_areas]


@pytest.mark.parametrize("sizes", [[(100, False)], [(10, False), (20, False)]])
@pytest.mark.parametrize("takes_orders", [True, False])
def test_a_product_out_of_stock_in_every_place(db, monkeypatch, takes_orders, sizes):
    """«אזל» is said only where the order menu says it, with one size or many."""
    product = _stored(db, sizes=sizes, price_min=10)
    assert menu_product(product)["in_stock"] is False
    producer = product.producer
    monkeypatch.setattr(product_order_menu, "product_orders_enabled", lambda: True)
    monkeypatch.setattr(
        product_order_menu, "takes_site_orders", lambda *_a, **_k: takes_orders
    )
    page = producer_detail.detail_payload(db, producer)
    assert page.products[0].sold_out is takes_orders
    outside = mcp_directory._product_summary(page.products[0])
    assert outside["sold_out"] is takes_orders
    told = chat.facts(producer, "", takes_site_orders=takes_orders)
    assert bool(told["products"][0].get("sold_out")) is takes_orders


def test_a_shop_open_one_day_a_week_that_is_closed_then_says_the_week_after():
    thursday = datetime(2027, 1, 7, 12, tzinfo=ISRAEL_TZ)
    closed = frozenset({thursday.date() + timedelta(days=1)})
    assert chat.next_opening("ו' 08:00-14:00", thursday, closed) == "שישי 15.1 08:00"
