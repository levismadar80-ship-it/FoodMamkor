"""«3 ב-100» on a product (Sapir 26/12/2026, Shopify item 4).

The deal's arithmetic is held by the case file the order bar also reads;
the rest one test each: only a one-price unit product, a set cheaper than
that many at the regular price, paused while a sale runs, the menu and the
quote and the order charge it, every total reads the line's saving, and only
the owner writes it.
"""

import json
from decimal import Decimal
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models.catalog import ProductVariant
from app.schemas.catalog import ProductOut
from app.schemas.product_order_buy import OrderQuoteIn
from app.services import product_multi_buy as mb
from app.models import product_prices
from app.services import product_order_create, product_order_menu_view, product_sale
from app.services import product_search
from app.services.mcp_business_out import product_extra
from app.services.natural_search import parse_query
from app.services.product_order_margin import order_margin  # noqa: F401 — imports cleanly
from app.utils.clock import utc_now
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent,
    slot_of,
    valid_order_payload,
)
from tests.conftest import auth_header, make_producer, make_user

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "multi_buy_cases.json").read_text()
)["cases"]
DAY = timedelta(days=1)


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_the_saving_over_a_products_lines(case):
    product = SimpleNamespace(
        id="p",
        price_min=Decimal(case["unit"]) / 100,
        price_max=None,
        price_unit="unit",
        variants=[
            SimpleNamespace(id=size, price_agorot=price)
            for size, price in case.get("sizes", {}).items()
        ],
        multi_buy_qty=case["deal"] and case["deal"]["qty"],
        multi_buy_price_agorot=case["deal"] and case["deal"]["price_agorot"],
        qty_discounts=case.get("steps"),
        sale_price_agorot=None,
        sale_started_at=None,
        sale_ends_at=None,
    )
    lines = [
        SimpleNamespace(
            product_id="p",
            variant_id=ln.get("size"),
            qty=ln["qty"],
            unit_price_agorot=ln["unit"],
        )
        for ln in case["lines"]
    ]
    mb.apply(lines, {"p": product})
    assert [ln.discount_agorot for ln in lines] == case["discounts"]
    assert sum(ln.discount_agorot for ln in lines) == case["saving"]


def _put(client, shop, qty, price, user=None):
    return client.put(
        f"/producers/me/products/{shop.bread.id}/multi-buy",
        json={"qty": qty, "price_agorot": price},
        headers=auth_header(user or shop.owner),
    )


def _order(client, shop, sent, qty):
    body = valid_order_payload(
        shop,
        slot_of(client, shop),
        code_for(client, shop, sent),
        items=[{"product_id": str(shop.bread.id), "qty": qty}],
    )
    return client.post("/product-orders", json=body)


def test_the_menu_the_quote_and_the_order_charge_the_deal(client, db, flag_on, sent):
    shop = Shop(db)
    assert _put(client, shop, 3, 7500).status_code == 200
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    assert bread["multi_buy"] == {"qty": 3, "price_agorot": 7500}
    quote = client.post(
        "/product-orders/quote",
        json={
            "producer_id": str(shop.id),
            "fulfilment": "pickup",
            "items": [{"product_id": str(shop.bread.id), "qty": 4}],
        },
    )
    assert quote.status_code == 200, quote.text
    assert quote.json()["subtotal_agorot"] == 7500 + 2800
    assert quote.json()["deal_saving_agorot"] == 900
    res = _order(client, shop, sent, 4)
    assert res.status_code == 201, res.text
    order = res.json()
    assert order["items"][0]["discount_agorot"] == 900
    assert order["estimated_total_agorot"] == 10300


def test_the_page_shows_the_deal(client, db):
    shop = Shop(db)
    assert _put(client, shop, 3, 7500).status_code == 200
    db.refresh(shop.bread)
    assert shop.bread.public_multi_buy == {"qty": 3, "price_agorot": 7500}


def test_the_set_must_cost_less_than_that_many(client, db):
    shop = Shop(db)
    res = _put(client, shop, 3, 8400)  # 3 × 28 ₪: no saving
    assert res.status_code == 409
    assert res.json()["detail"] == mb.NOT_LOWER_DETAIL


def test_a_range_or_a_weighed_product_has_no_deal(client, db):
    shop = Shop(db)
    res = client.put(
        f"/producers/me/products/{shop.cheese.id}/multi-buy",
        json={"qty": 2, "price_agorot": 20000},
        headers=auth_header(shop.owner),
    )
    assert res.status_code == 409
    assert res.json()["detail"] == mb.NOT_ELIGIBLE_DETAIL


def test_the_deal_pauses_while_a_sale_runs(client, db):
    shop = Shop(db)
    assert _put(client, shop, 3, 7500).status_code == 200
    db.refresh(shop.bread)
    shop.bread.sale_price_agorot = 2200
    shop.bread.sale_started_at = utc_now() - DAY
    shop.bread.sale_ends_at = utc_now() + DAY
    db.commit()
    assert product_prices.deal_of(shop.bread) is None
    shop.bread.sale_ends_at = utc_now() - 1 * timedelta(minutes=1)
    db.commit()
    assert product_prices.deal_of(shop.bread) == (3, 7500)


def test_a_lower_regular_price_ends_the_saving_not_the_order(client, db):
    shop = Shop(db)
    assert _put(client, shop, 3, 7500).status_code == 200
    db.refresh(shop.bread)
    shop.bread.price_min = 20  # 3 × 20 = 60 < 75: no saving left
    shop.bread.price_max = 20
    db.commit()
    assert product_prices.deal_of(shop.bread) is None


def test_removing_the_deal(client, db):
    shop = Shop(db)
    assert _put(client, shop, 3, 7500).status_code == 200
    res = client.delete(
        f"/producers/me/products/{shop.bread.id}/multi-buy",
        headers=auth_header(shop.owner),
    )
    assert res.status_code == 200
    assert res.json()["multi_buy_qty"] is None


def test_only_the_owner_writes_the_deal(client, db):
    shop = Shop(db)
    other = make_producer(db, name="אחר")
    stranger = make_user(db, role="producer", email="stranger-mb@example.com")
    stranger.producer_id = other.id
    stranger.is_producer = True
    db.commit()
    assert _put(client, shop, 3, 7500, user=stranger).status_code == 404


def test_every_total_reads_the_saving():
    line = SimpleNamespace(unit_price_agorot=2800, qty=4, discount_agorot=900)
    free = SimpleNamespace(
        unit_price_agorot=1000, qty=1
    )  # a free line: no column value
    assert mb.line_total_agorot(line) == 10300
    assert mb.lines_total_agorot([line, free]) == 11300


STEPS = [{"min_qty": 5, "percent": 10}, {"min_qty": 10, "percent": 15}]


def _put_steps(client, shop, steps, product=None, user=None):
    return client.put(
        f"/producers/me/products/{(product or shop.bread).id}/quantity-discounts",
        json={"steps": steps},
        headers=auth_header(user or shop.owner),
    )


def test_percent_steps_reach_the_menu_the_quote_and_the_order(
    client, db, flag_on, sent
):
    shop = Shop(db)
    res = _put_steps(client, shop, STEPS)
    assert res.status_code == 200, res.text
    assert res.json()["qty_discounts"] == res.json()["set_qty_discounts"] == STEPS
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    assert bread["qty_discounts"] == STEPS
    quote = client.post(
        "/product-orders/quote",
        json={
            "producer_id": str(shop.id),
            "fulfilment": "pickup",
            "items": [{"product_id": str(shop.bread.id), "qty": 5}],
        },
    ).json()
    assert (quote["subtotal_agorot"], quote["deal_saving_agorot"]) == (12600, 1400)
    order = _order(client, shop, sent, 5)
    assert order.status_code == 201, order.text
    assert order.json()["items"][0]["discount_agorot"] == 1400
    assert order.json()["estimated_total_agorot"] == 12600


def test_a_product_has_a_set_or_steps_and_the_last_one_set_wins(client, db):
    shop = Shop(db)
    assert _put(client, shop, 3, 7500).status_code == 200
    out = _put_steps(client, shop, STEPS).json()
    assert out["multi_buy"] is None and out["multi_buy_qty"] is None
    out = _put(client, shop, 3, 7500).json()
    assert out["qty_discounts"] is None and out["set_qty_discounts"] is None


@pytest.mark.parametrize(
    "steps",
    [
        [],
        [{"min_qty": 1, "percent": 10}],
        [{"min_qty": 5, "percent": 91}],
        [{"min_qty": 5, "percent": 10}, {"min_qty": 5, "percent": 15}],
        [{"min_qty": 5, "percent": 10}, {"min_qty": 10, "percent": 10}],
        [{"min_qty": n, "percent": n} for n in (2, 3, 4, 5)],
        [{"min_qty": 5, "percent": 10, "price": 1}],
    ],
)
def test_steps_that_make_no_sense_are_refused(client, db, steps):
    shop = Shop(db)
    assert _put_steps(client, shop, steps).status_code == 422
    db.refresh(shop.bread)
    assert shop.bread.qty_discounts is None


def test_steps_pause_during_a_sale_and_come_off(client, db):
    shop = Shop(db)
    assert _put_steps(client, shop, STEPS).status_code == 200
    shop.bread.sale_price_agorot = 2000
    shop.bread.sale_started_at = utc_now() - DAY
    shop.bread.sale_ends_at = utc_now() + DAY
    assert product_prices.public_steps(shop.bread) is None
    line = SimpleNamespace(product_id=shop.bread.id, variant_id=None, qty=10)
    mb.apply([line], {shop.bread.id: shop.bread})
    assert line.discount_agorot == 0
    db.rollback()
    res = client.delete(
        f"/producers/me/products/{shop.bread.id}/quantity-discounts",
        headers=auth_header(shop.owner),
    )
    assert res.status_code == 200
    assert res.json()["set_qty_discounts"] is None


def test_steps_refuse_a_range_and_another_owner(client, db):
    shop = Shop(db)
    res = _put_steps(client, shop, STEPS, product=shop.cheese)
    assert res.status_code == 409
    assert res.json()["detail"] == mb.STEPS_NOT_ELIGIBLE_DETAIL
    other = make_producer(db, name="אחר")
    stranger = make_user(db, role="producer", email="stranger-qd@example.com")
    stranger.producer_id = other.id
    db.commit()
    assert _put_steps(client, shop, STEPS, user=stranger).status_code == 404
    db.refresh(shop.bread)
    assert shop.bread.qty_discounts is None


@pytest.mark.parametrize("change", [{"price_unit": "kg"}, {"price_max": 40}])
def test_steps_refuse_a_weighed_or_a_ranged_price(client, db, change):
    shop = Shop(db)
    for field, value in change.items():
        setattr(shop.bread, field, value)
    db.commit()
    assert _put_steps(client, shop, STEPS).status_code == 409


def test_steps_reach_the_agents_business_and_menu(client, db, flag_on):
    shop = Shop(db)
    assert _put_steps(client, shop, STEPS).status_code == 200
    db.refresh(shop.bread)
    out = ProductOut.model_validate(shop.bread)
    assert product_extra(out)["quantity_discounts"] == STEPS
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    assert bread["qty_discounts"] == STEPS
    cards = product_search.product_cards(db, parse_query("חלה"), "חלה")
    card = next(c for c in cards if c["id"] == shop.bread.id)
    assert card["qty_discounts"] == STEPS


@pytest.mark.parametrize(
    ("offset", "unit", "saves"),
    [(-1, 2200, False), (0, 2800, True), (1, 2800, True)],
    ids=["before the end", "at the end", "after the end"],
)
@pytest.mark.parametrize(
    ("discount", "shown_as", "worth"),
    [
        ({"multi_buy_qty": 3, "multi_buy_price_agorot": 7500}, "multi_buy", 900),
        (
            {"qty_discounts": [{"min_qty": 3, "percent": 10}]},
            "qty_discounts",
            840,
        ),
    ],
    ids=["set", "percent"],
)
def test_a_cart_is_priced_at_one_moment(
    db, monkeypatch, discount, shown_as, worth, offset, unit, saves
):
    """The sale ends while the cart is being priced: the sale price and the
    quantity discount never meet, whichever kind it is. The clock runs a
    minute with every read of it."""
    shop = Shop(db)
    end = utc_now() + DAY
    for column, value in discount.items():
        setattr(shop.bread, column, value)
    shop.bread.sale_price_agorot = 2200
    shop.bread.sale_started_at = end - 2 * DAY
    shop.bread.sale_ends_at = end
    db.commit()
    ticks = (end + timedelta(minutes=offset + n) for n in range(100))
    clock = lambda: next(ticks)  # noqa: E731
    monkeypatch.setattr(product_order_create, "utc_now", clock)
    monkeypatch.setattr(product_sale, "utc_now", clock)
    monkeypatch.setattr(product_prices, "utc_now", clock)
    body = OrderQuoteIn(
        producer_id=shop.id,
        fulfilment="pickup",
        items=[{"product_id": shop.bread.id, "qty": 3}],
    )
    (line,) = product_order_create.order_lines(db, body, False)
    assert (line.unit_price_agorot, line.discount_agorot) == (
        unit,
        worth if saves else 0,
    )
    menu_ticks = (end + timedelta(minutes=offset + n) for n in range(100))
    clock = lambda: next(menu_ticks)  # noqa: E731
    monkeypatch.setattr(product_order_menu_view, "utc_now", clock)
    monkeypatch.setattr(product_sale, "utc_now", clock)
    monkeypatch.setattr(product_prices, "utc_now", clock)
    shown = product_order_menu_view.menu_product(shop.bread)
    assert shown["price_min_agorot"] == unit
    assert (shown["sale"] is None) == (shown[shown_as] is not None) == saves


def _sizes(db, shop, *prices):
    made = [
        ProductVariant(
            product_id=shop.bread.id, name=name, price_agorot=price, position=n
        )
        for n, (name, price) in enumerate(zip(("קטנה", "גדולה"), prices, strict=True))
    ]
    db.add_all(made)
    db.commit()
    db.refresh(shop.bread)
    return made


def test_steps_on_sizes_cost_the_same_in_the_quote_and_the_order(
    client, db, flag_on, sent
):
    """Sizes at different prices: the units of both reach the step together,
    and 10% comes off each size's own price. No set and no sale there."""
    shop = Shop(db)
    small, big = _sizes(db, shop, 2000, None)  # big at the product's 28 ₪
    assert _put(client, shop, 3, 5000).status_code == 409
    res = _put_steps(client, shop, STEPS)
    assert res.status_code == 200, res.text
    assert res.json()["qty_discounts"] == STEPS
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    bread = next(p for p in menu["products"] if p["id"] == str(shop.bread.id))
    assert bread["qty_discounts"] == STEPS
    items = [
        {"product_id": str(shop.bread.id), "variant_id": str(small.id), "qty": 3},
        {"product_id": str(shop.bread.id), "variant_id": str(big.id), "qty": 2},
    ]
    quote = client.post(
        "/product-orders/quote",
        json={"producer_id": str(shop.id), "fulfilment": "pickup", "items": items},
    )
    assert quote.status_code == 200, quote.text
    assert quote.json()["deal_saving_agorot"] == 600 + 560
    body = valid_order_payload(
        shop, slot_of(client, shop), code_for(client, shop, sent), items=items
    )
    order = client.post("/product-orders", json=body)
    assert order.status_code == 201, order.text
    assert [i["discount_agorot"] for i in order.json()["items"]] == [600, 560]
    assert order.json()["estimated_total_agorot"] == 3 * 2000 + 2 * 2800 - 1160


def test_steps_need_an_exact_price_of_every_size(client, db, flag_on):
    """A size that falls back to a price range has no exact price."""
    shop = Shop(db)
    shop.bread.price_max = 40
    _small, big = _sizes(db, shop, 2000, None)
    assert _put_steps(client, shop, STEPS).status_code == 409
    big.price_agorot = 3500
    db.commit()
    assert _put_steps(client, shop, STEPS).status_code == 200
    # The product's own range is of no matter once each size has its price.
    items = [{"product_id": str(shop.bread.id), "variant_id": str(big.id), "qty": 5}]
    quote = client.post(
        "/product-orders/quote",
        json={"producer_id": str(shop.id), "fulfilment": "pickup", "items": items},
    ).json()
    assert quote["deal_saving_agorot"] == 1750


def test_steps_on_a_single_size_ordered_without_naming_it(client, db, flag_on):
    shop = Shop(db)
    db.add(ProductVariant(product_id=shop.bread.id, name="גדולה", price_agorot=3500))
    db.commit()
    db.refresh(shop.bread)
    assert _put_steps(client, shop, STEPS).status_code == 200
    quote = client.post(
        "/product-orders/quote",
        json={
            "producer_id": str(shop.id),
            "fulfilment": "pickup",
            "items": [{"product_id": str(shop.bread.id), "qty": 5}],
        },
    ).json()
    assert quote["deal_saving_agorot"] == 1750
