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
from app.services.product_sale import compare_agorot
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


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_the_price_a_product_is_compared_by(case):
    product = Product(
        id=uuid.uuid4(),
        name="מוצר",
        price_min=_decimal(case["price_min"]),
        price_max=_decimal(case.get("price_max")),
        price_unit=case.get("price_unit"),
        in_stock=True,
    )
    product.variants = [
        ProductVariant(
            id=uuid.uuid4(),
            name=str(i),
            price_agorot=_agorot(size["price"]),
            in_stock=size["in_stock"],
        )
        for i, size in enumerate(case.get("sizes", []))
    ]
    if "sale" in case:
        product.sale_price_agorot = _agorot(case["sale"])
        product.sale_started_at = utc_now() - timedelta(days=1)
        product.sale_ends_at = utc_now() + timedelta(days=3)
    assert compare_agorot(product) == case["want"]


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
