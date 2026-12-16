"""MEH-4233 — the owner's orders tab and hours card.

1. GET /producers/me/product-orders takes `status` more than once, so the tab
   reads its open orders in one request and its closed ones in another
   (it sent ~15 on every load, against 120 a minute per IP), and `newest`
   gives the latest page of closed orders without a count first.
2. GET /producers/me/order-windows names the business's delivery zones, so
   the hours card can give a zone its own hours (before, only the API could).
"""

import uuid
from datetime import datetime, timedelta

import pytest

from app.models.product_orders import ProductOrder
from app.routers import product_orders as orders_module
from tests.conftest import auth_header, make_producer, make_user

LIST = "/producers/me/product-orders"


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(orders_module, "product_orders_enabled", lambda: True)


def _owner(db, **fields):
    producer = make_producer(db, name=f"משק {uuid.uuid4().hex[:6]}")
    for key, value in fields.items():
        setattr(producer, key, value)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _orders(db, producer, statuses):
    """One order a status, an hour apart in the listed order."""
    start = datetime(2026, 12, 6, 8)
    for i, status in enumerate(statuses):
        db.add(
            ProductOrder(
                producer_id=producer.id,
                customer_name="דנה",
                customer_phone="0501234567",
                fulfilment="pickup",
                status=status,
                slot_start=start + timedelta(hours=i),
                slot_end=start + timedelta(hours=i + 1),
                estimated_total_agorot=1000,
            )
        )
    db.commit()


def test_several_statuses_in_one_request(client, db, flag_on):
    user, producer = _owner(db)
    _orders(db, producer, ["pending", "confirmed", "handed", "declined", "ready"])
    res = client.get(
        LIST,
        params=[("status", "pending"), ("status", "confirmed"), ("status", "ready")],
        headers=auth_header(user),
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["total"] == 3
    assert [o["status"] for o in body["orders"]] == ["pending", "confirmed", "ready"]


def test_one_status_still_works_as_before(client, db, flag_on):
    user, producer = _owner(db)
    _orders(db, producer, ["pending", "confirmed"])
    res = client.get(LIST, params={"status": "pending"}, headers=auth_header(user))
    assert res.status_code == 200
    assert [o["status"] for o in res.json()["orders"]] == ["pending"]


def test_an_unknown_status_in_the_list_is_refused(client, db, flag_on):
    user, _ = _owner(db)
    res = client.get(
        LIST, params=[("status", "pending"), ("status", "nope")], headers=auth_header(user)
    )
    assert res.status_code == 422


def test_newest_gives_the_latest_page_first(client, db, flag_on):
    user, producer = _owner(db)
    _orders(db, producer, ["handed", "declined", "handed", "no_show"])
    res = client.get(
        LIST,
        params=[("status", "handed"), ("status", "declined"), ("status", "no_show"),
                ("newest", "true"), ("limit", "2")],
        headers=auth_header(user),
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total"] == 4
    assert [o["status"] for o in body["orders"]] == ["no_show", "handed"]
    soonest = client.get(
        LIST, params=[("status", "handed"), ("status", "declined"), ("limit", "2")],
        headers=auth_header(user),
    ).json()["orders"]
    assert [o["status"] for o in soonest] == ["handed", "declined"]


def test_another_business_orders_stay_out_of_a_multi_status_list(client, db, flag_on):
    user, _ = _owner(db)
    _, other = _owner(db)
    _orders(db, other, ["pending", "confirmed"])
    res = client.get(
        LIST, params=[("status", "pending"), ("status", "confirmed")], headers=auth_header(user)
    )
    assert res.json() == {"orders": [], "total": 0}


def test_order_windows_name_the_delivery_zones(client, db, flag_on):
    user, _ = _owner(
        db,
        delivery_zones=[
            {"name": "צפון", "delivery_days": []},
            {"name": "מרכז", "delivery_days": []},
        ],
    )
    res = client.get("/producers/me/order-windows", headers=auth_header(user))
    assert res.status_code == 200, res.text
    assert res.json()["delivery_zones"] == ["מרכז", "צפון"]


def test_a_business_with_no_zones_gets_an_empty_list(client, db, flag_on):
    user, _ = _owner(db)
    res = client.get("/producers/me/order-windows", headers=auth_header(user))
    assert res.json()["delivery_zones"] == []


def test_a_zone_window_saved_from_the_card_comes_back(client, db, flag_on):
    user, _ = _owner(db, delivery_zones=[{"name": "צפון", "delivery_days": []}])
    week = {
        "windows": [
            {"weekday": 2, "start_time": "16:00", "end_time": "20:00", "fulfilment": "delivery"},
            {"weekday": 2, "start_time": "10:00", "end_time": "12:00",
             "fulfilment": "delivery", "zone_name": "צפון"},
        ]
    }
    res = client.put("/producers/me/order-windows", json=week, headers=auth_header(user))
    assert res.status_code == 200, res.text
    assert sorted((w["zone_name"] or "") for w in res.json()["windows"]) == ["", "צפון"]


def test_more_status_values_than_there_are_statuses_is_refused(client, db, flag_on):
    user, _ = _owner(db)
    res = client.get(LIST, params=[("status", "pending")] * 10, headers=auth_header(user))
    assert res.status_code == 422
