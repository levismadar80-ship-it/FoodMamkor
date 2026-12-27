"""A product sold only between two dates (Sapir, 26/12/2026).

Cells: no dates / one bound / both · the first and last day count · the day is
the Israel clock's · before the season the product is shown and ordered only
for days inside it · after it, off every public read and kept in the dashboard
· only the owner writes the dates, in order · no weekly repeat of a product
with a last day · an AI app of the owner reads, sets and clears them.
"""

import json
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

from app.models.models import Product
from app.models.product_orders import ProductOrder
from app.models.utc_datetime import as_utc
from app.services import admin_producer_reads, product_weekdays
from app.utils.clock import ISRAEL_TZ, israel_today
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent,
    valid_order_payload,
)
from tests.conftest import auth_header, make_user

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "product_season_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]


def _date(text):
    return date.fromisoformat(text) if text else None


def _season(db, product, first=None, last=None):
    product.available_from = first
    product.available_until = last
    db.commit()


def _slot(client, shop):
    # The last one offered: with a slot of today, «ended the day before» would
    # also be «ended before today», which another rule answers.
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    slot = [s["start"] for s in menu["slots"] if s["fulfilment"] == "pickup"][-1]
    return slot, as_utc(datetime.fromisoformat(slot)).astimezone(ISRAEL_TZ).date()


def _order(client, shop, sent, slot, product, **more):
    items = [{"product_id": str(product.id), "qty": 1}]
    body = valid_order_payload(shop, slot, code_for(client, shop, sent), items=items)
    return client.post("/product-orders", json={**body, **more})


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_the_rule(case):
    got = product_weekdays.in_season(
        _date(case["from"]), _date(case["until"]), _date(case["day"])
    )
    assert got is case["open"]


def test_the_day_is_the_israel_clocks(db):
    shop = Shop(db)
    _season(db, shop.bread, last=date(2026, 11, 19))
    # 22:30 UTC on 19/11 is already 20/11 in Israel.
    product_weekdays.refuse_out_of_season(
        db, [shop.bread.id], datetime(2026, 11, 19, 21, 30)
    )
    with pytest.raises(Exception) as err:
        product_weekdays.refuse_out_of_season(
            db, [shop.bread.id], datetime(2026, 11, 19, 22, 30)
        )
    assert err.value.status_code == 409


def test_an_order_on_the_first_and_last_day_passes(client, db, flag_on, sent):
    shop = Shop(db)
    slot, day = _slot(client, shop)
    _season(db, shop.bread, day, day)
    assert _order(client, shop, sent, slot, shop.bread).status_code == 201


@pytest.mark.parametrize("side", ["before", "after"])
def test_an_order_outside_the_season_is_refused_by_name(
    client, db, flag_on, sent, side
):
    shop = Shop(db)
    slot, day = _slot(client, shop)
    one = timedelta(days=1)
    first, last = (day + one, None) if side == "before" else (None, day - one)
    _season(db, shop.bread, first, last)
    res = _order(client, shop, sent, slot, shop.bread)
    assert res.status_code == 409
    assert res.json()["detail"] == product_weekdays.out_of_season_detail(
        "חלה", first, last
    )
    assert db.query(ProductOrder).count() == 0


def test_before_the_season_it_is_shown_with_its_dates(client, db, flag_on):
    shop = Shop(db)
    first = israel_today() + timedelta(days=5)
    _season(db, shop.bread, first)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()["products"]
    row = next(p for p in menu if p["id"] == str(shop.bread.id))
    assert (row["available_from"], row["available_until"]) == (first.isoformat(), None)
    page = client.get(f"/producers/{shop.id}").json()["products"]
    assert (
        next(p for p in page if p["id"] == str(shop.bread.id))["available_from"]
        == first.isoformat()
    )


@pytest.mark.parametrize("days_ago,shown", [(0, True), (1, False)])
def test_after_the_last_day_it_leaves_the_page_and_stays_with_the_owner(
    client, db, flag_on, days_ago, shown
):
    shop = Shop(db)
    _season(db, shop.bread, last=israel_today() - timedelta(days=days_ago))
    pid = str(shop.bread.id)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()["products"]
    page = client.get(f"/producers/{shop.id}").json()["products"]
    assert (pid in [p["id"] for p in menu]) is shown
    assert (pid in [p["id"] for p in page]) is shown
    assert (
        db.query(Product.id)
        .filter(Product.id == shop.bread.id, Product.on_public_page())
        .first()
        is not None
    ) is shown
    mine = client.get("/producers/me/products", headers=shop.headers).json()
    assert pid in [p["id"] for p in mine]


def _put(client, shop, headers, **body):
    return client.put(
        f"/producers/me/products/{shop.bread.id}", json=body, headers=headers
    )


def test_the_owner_sets_and_clears_the_dates(client, db, flag_on):
    shop = Shop(db)
    res = _put(client, shop, shop.headers, available_from="2027-01-10")
    assert res.status_code == 200, res.text
    assert res.json()["available_from"] == "2027-01-10"
    # One end alone is checked against the other one stored on the row.
    bad = _put(client, shop, shop.headers, available_until="2027-01-09")
    assert bad.status_code == 422
    assert (
        _put(client, shop, shop.headers, name="חלה").json()["available_from"]
        == "2027-01-10"
    )
    cleared = _put(client, shop, shop.headers, available_from=None)
    assert cleared.json()["available_from"] is None


def test_a_new_product_with_its_dates_backwards_is_refused(client, db, flag_on):
    shop = Shop(db)
    body = {
        "name": "סופגנייה",
        "available_from": "2027-01-10",
        "available_until": "2027-01-09",
    }
    res = client.post("/producers/me/products", json=body, headers=shop.headers)
    assert res.status_code == 422


def test_nobody_else_writes_the_dates(client, db, flag_on):
    shop = Shop(db)
    other = Shop(db)
    buyer = auth_header(make_user(db))
    for headers in (other.headers, buyer, {}):
        res = _put(client, shop, headers, available_until="2027-01-10")
        assert res.status_code in (401, 403, 404)
    db.refresh(shop.bread)
    assert shop.bread.available_until is None


def test_a_new_product_keeps_its_dates(client, db, flag_on):
    shop = Shop(db)
    body = {
        "name": "סופגנייה",
        "available_from": "2027-01-10",
        "available_until": "2027-01-10",
    }
    res = client.post("/producers/me/products", json=body, headers=shop.headers)
    assert res.status_code in (200, 201), res.text
    row = db.query(Product).filter(Product.name == "סופגנייה").one()
    assert row.available_from == row.available_until == date(2027, 1, 10)


def test_an_ended_product_is_out_of_the_quote(client, db, flag_on):
    """A cart saved before the last day, or an AI app that kept the id."""
    shop = Shop(db)
    body = {
        "producer_id": str(shop.id),
        "fulfilment": "pickup",
        "items": [{"product_id": str(shop.bread.id), "qty": 1}],
    }
    assert client.post("/product-orders/quote", json=body).status_code == 200
    _season(db, shop.bread, last=israel_today() - timedelta(days=1))
    assert client.post("/product-orders/quote", json=body).status_code == 409


def test_the_admin_still_reads_an_ended_product(db):
    shop = Shop(db)
    _season(db, shop.bread, last=israel_today() - timedelta(days=1))
    db.expire_all()
    producer = admin_producer_reads.admin_producer_or_404(db, shop.producer.id)
    assert shop.bread.id not in [p.id for p in producer.products]
    assert shop.bread.id in [p.id for p in producer.hidden_products]
