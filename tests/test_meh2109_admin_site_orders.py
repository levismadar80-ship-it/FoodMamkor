"""Refs MEH-2109 (20/12/2026): «הזמנות דרך האתר» on /admin/analytics.

Sapir asked whether there were real orders through the site. The card counts
orders customers sent (source "site") to live businesses in the last 30 days,
by where each stands now. Behaviour only: rows in, GET /admin/analytics out.
"""

from datetime import timedelta

from app.models import ProductOrder
from app.models.product_orders import PRODUCT_ORDER_STATUSES
from app.services import admin_dashboard
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user


def _order(db, producer, status, **over):
    now = utc_now()
    days_ago = over.pop("days_ago", 1)
    db.add(
        ProductOrder(
            producer_id=producer.id,
            customer_name="דנה לוי",
            customer_phone="+972501234567",
            fulfilment="pickup",
            slot_start=now + timedelta(days=1),
            slot_end=now + timedelta(days=1, hours=2),
            estimated_total_agorot=8600,
            status=status,
            source=over.get("source", "site"),
            via_app=over.get("via_app"),
            created_at=now - timedelta(days=days_ago),
        )
    )


def _card(client, db):
    db.commit()
    admin = make_user(db, role="admin")
    resp = client.get("/admin/analytics", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    return resp.json()["site_orders"]


def test_no_orders_is_all_zero(client, db):
    assert _card(client, db) == {
        "days": 30,
        "total": 0,
        "businesses": 0,
        "handed": 0,
        "open": 0,
        "not_done": 0,
        "via_ai": 0,
    }


def test_orders_are_split_by_where_they_stand_and_others_are_left_out(client, db):
    bakery = make_producer(db, name="מאפיית הכפר")
    dairy = make_producer(db, name="מחלבת הגליל")
    test_shop = make_producer(db, name="עסק לבדיקה")
    test_shop.is_test = True
    paused = make_producer(db, name="מושהה מאז", status="inactive")
    _order(db, bakery, "handed")
    _order(db, bakery, "confirmed", via_app="Claude")
    _order(db, dairy, "declined")
    _order(db, dairy, "no_show")
    # Not through the site, too old, a test business.
    _order(db, dairy, "handed", source="owner")
    _order(db, bakery, "handed", days_ago=31)
    _order(db, test_shop, "handed")
    # A business paused since the order still had a real order.
    _order(db, paused, "handed")
    assert _card(client, db) == {
        "days": 30,
        "total": 5,
        "businesses": 3,
        "handed": 2,
        "open": 1,
        "not_done": 2,
        "via_ai": 1,
    }


def test_every_order_status_is_in_exactly_one_bucket():
    # Rule-5a review 20/12: a new status would count in `total` and in no
    # bucket, and nothing would fail.
    buckets = (
        admin_dashboard._HANDED,
        admin_dashboard._OPEN,
        admin_dashboard._NOT_DONE,
    )
    flat = [s for bucket in buckets for s in bucket]
    assert sorted(flat) == sorted(PRODUCT_ORDER_STATUSES)
