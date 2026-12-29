"""Refs MEH-4896 (27/12/2026): «הנחות על מוצרים» on /admin/analytics.

How many live businesses give a discount now, by kind. Behaviour only: rows
in, GET /admin/analytics out.
"""

from datetime import timedelta

from app.models import Product
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user

SET = {"multi_buy_qty": 3, "multi_buy_price_agorot": 7500}
STEPS = {"qty_discounts": [{"min_qty": 5, "percent": 10}]}


def _product(db, producer, **over):
    fields = {"name": "לחם", "price_min": 30, "price_unit": "unit", **over}
    db.add(Product(producer_id=producer.id, **fields))


def _sale(ends_in_days=5):
    now = utc_now()
    return {
        "sale_price_agorot": 2200,
        "sale_started_at": now - timedelta(days=10),
        "sale_ends_at": now + timedelta(days=ends_in_days),
    }


def _card(client, db):
    db.commit()
    admin = make_user(db, role="admin")
    resp = client.get("/admin/analytics", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    return resp.json()["product_discounts"]


def test_no_discount_is_zero_of_the_live_businesses(client, db):
    _product(db, make_producer(db, name="מאפיית הכפר"))
    assert _card(client, db) == {
        "live_businesses": 1,
        "businesses": 0,
        "sale": 0,
        "set": 0,
        "percent": 0,
    }


def test_each_business_counts_once_and_in_each_of_its_kinds(client, db):
    both = make_producer(db, name="מאפיית הכפר")
    _product(db, both, **_sale())
    _product(db, both, **_sale())
    _product(db, both, **SET)
    _product(db, make_producer(db, name="מחלבת הגליל"), **STEPS)
    assert _card(client, db) == {
        "live_businesses": 2,
        "businesses": 2,
        "sale": 1,
        "set": 1,
        "percent": 1,
    }


def test_a_discount_the_page_does_not_show_is_not_counted(client, db):
    ended = make_producer(db, name="מבצע שנגמר")
    _product(db, ended, **_sale(ends_in_days=-1))
    overtaken = make_producer(db, name="המחיר ירד מתחת לסט")
    _product(db, overtaken, **{**SET, "price_min": 20})
    hidden = make_producer(db, name="מוצרים מוסתרים")
    _product(db, hidden, **SET, hidden_by_admin_at=utc_now())
    _product(db, hidden, **SET, is_draft=True)
    test_shop = make_producer(db, name="עסק לבדיקה")
    test_shop.is_test = True
    _product(db, test_shop, **SET)
    _product(db, make_producer(db, name="מושהה", status="inactive"), **SET)
    card = _card(client, db)
    assert card["live_businesses"] == 3
    assert card["businesses"] == card["set"] == card["sale"] == 0
