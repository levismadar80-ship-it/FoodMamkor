"""Products by price (Sapir 30/12/2026): the one price a product is compared
by, and the order and ceiling of GET /search/products, which go over every
match and not over the few cards on the page."""

import json
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from app.models.catalog import Product, ProductVariant
from app.services.product_price_order import compare_agorot_sql
from app.services.product_sale import public_sale
from app.utils.clock import utc_now
from tests.conftest import make_producer

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "product_compare_price_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]


def _decimal(shekels):
    return None if shekels is None else Decimal(str(shekels))


def _agorot(shekels):
    return None if shekels is None else round(shekels * 100)


def _stored(db, *, sizes=(), sale=None, **fields):
    """A product in the database; `sale` = (price in shekels, percent)."""
    producer = make_producer(db, name=f"בית עסק {uuid.uuid4().hex[:6]}")
    product = Product(id=uuid.uuid4(), producer_id=producer.id, name="מוצר", **fields)
    db.add(product)
    db.flush()
    for i, (price, in_stock) in enumerate(sizes):
        db.add(
            ProductVariant(
                product_id=product.id,
                name=str(i),
                price_agorot=_agorot(price),
                in_stock=in_stock,
            )
        )
    db.commit()
    if sale is not None:
        product.sale_price_agorot = _agorot(sale[0])
        product.sale_percent = sale[1]
        product.sale_started_at = utc_now() - timedelta(days=1)
        product.sale_ends_at = utc_now() + timedelta(days=3)
        db.commit()
    db.refresh(product)
    return product


def _compared(db, product, now=None):
    price = compare_agorot_sql(now or utc_now())
    return db.query(price).filter(Product.id == product.id).scalar()


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_the_price_a_product_is_compared_by(db, case):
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
    assert _compared(db, product) == case["want"]


# (own price, its high end, sizes, sale): each one a rule of product_sale.py.
SALES = {
    "a percent off the sizes": (None, None, [(45.5, True), (90, True)], (None, 15)),
    "a percent, the cheap size sold out": (
        None,
        None,
        [(45, False), (90, True)],
        (None, 10),
    ),
    "a percent, every size sold out": (
        None,
        None,
        [(45, False), (90, False)],
        (None, 10),
    ),
    "a percent, a size at the product's own price": (
        33.3,
        33.3,
        [(None, True), (90, True)],
        (None, 7),
    ),
    "a percent, no size priced": (50, None, [(None, True)], (None, 10)),
    "a percent, a size with no exact price": (
        50,
        70,
        [(None, True), (90, True)],
        (None, 10),
    ),
    "a sale price that is not lower": (50, None, [], (50, None)),
    "a sale price on a range": (50, 70, [], (40, None)),
    "a sale price beside a priced size": (50, None, [(90, True)], (40, None)),
    "a sale price beside a size with no price": (50, None, [(None, True)], (40, None)),
}


@pytest.mark.parametrize("name", SALES)
@pytest.mark.parametrize("days", [0, -2, 4], ids=["running", "not yet", "over"])
def test_the_sale_the_page_shows_is_the_price_compared(db, name, days):
    low, high, sizes, sale = SALES[name]
    product = _stored(
        db, sizes=sizes, sale=sale, price_min=_decimal(low), price_max=_decimal(high)
    )
    now = utc_now() + timedelta(days=days)
    shown = public_sale(product, now)
    if shown is not None:
        assert _compared(db, product, now) == shown["price_agorot"]
        return
    in_stock = [price for price, there in sizes if there] or [p for p, _ in sizes]
    regular = min([low if p is None else p for p in in_stock] or [low])
    assert _compared(db, product, now) == _agorot(regular)


def _shop(db, name, prices):
    producer = make_producer(db, name=name)
    for i, price in enumerate(prices):
        db.add(
            Product(
                id=uuid.uuid4(),
                producer_id=producer.id,
                name=f"עוגה {name} {i:02}",
                price_min=price,
            )
        )
    db.commit()


def _prices(client, **params):
    resp = client.get("/search/products", params={"q": "עוגה", **params})
    assert resp.status_code == 200, resp.text
    return [
        None if c["price_min"] is None else float(c["price_min"]) for c in resp.json()
    ]


def test_the_cheapest_is_found_past_the_first_cards(client, db):
    # 40 dear cakes come first by name; the cheap one is the last match read.
    _shop(db, "א", [200 + i for i in range(40)])
    _shop(db, "ת", [35])
    assert 35 not in _prices(client, limit=2)
    assert _prices(client, sort="price_asc") == [35, 200, 201]
    assert _prices(client, sort="price_desc") == [239, 238, 35]


def test_the_extreme_price_is_found_past_any_number_of_matches(client, db):
    # 520 matches stand before both by name; the sort once read only 500.
    for n in range(4):
        _shop(db, f"א{n}", [60 + i % 5 for i in range(130)])
    _shop(db, "ת", [900, 20])
    assert _prices(client, sort="price_asc", limit=3) == [20, 60, 60]
    assert _prices(client, sort="price_desc", limit=3) == [900, 64, 64]
    assert _prices(client, price_up_to=30) == [20]


def test_equal_prices_stand_by_the_best_match(client, db):
    _shop(db, "ב", [50, 50])
    _shop(db, "א", [50])
    for sort in ("price_asc", "price_desc"):
        resp = client.get("/search/products", params={"q": "עוגה", "sort": sort})
        assert [c["name"] for c in resp.json()] == [
            "עוגה א 00",
            "עוגה ב 00",
            "עוגה ב 01",
        ]


def test_no_price_stands_last_both_ways(client, db):
    _shop(db, "א", [None])
    _shop(db, "ב", [80])
    _shop(db, "ג", [40])
    assert _prices(client, sort="price_asc") == [40, 80, None]
    assert _prices(client, sort="price_desc") == [80, 40, None]


def test_a_ceiling_keeps_only_what_is_priced_under_it(client, db):
    _shop(db, "א", [None, 30, 31])
    _shop(db, "ב", [50])
    assert _prices(client, price_up_to=30) == [30]
    assert _prices(client, price_up_to=50, sort="price_desc") == [50, 31, 30]


def test_nothing_under_the_ceiling_is_not_another_search(client, db, monkeypatch):
    # The words did match: the spelling retry would answer with other products.
    from app.routers import search

    def _no_retry(*_args):
        raise AssertionError("retried another spelling")

    monkeypatch.setattr(search, "fallback_queries", _no_retry)
    _shop(db, "א", [90])
    assert _prices(client, price_up_to=30) == []


@pytest.mark.parametrize("params", [{"sort": "cheap"}, {"price_up_to": 37}])
def test_an_unknown_choice_is_refused(client, params):
    resp = client.get("/search/products", params={"q": "עוגה", **params})
    assert resp.status_code == 422
