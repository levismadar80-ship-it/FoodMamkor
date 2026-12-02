"""MEH-4157 stage B — an ordering window per pickup point or delivery zone.

A window may name one of the business's own pickup points (pickup) or one of
its delivery zones (delivery). Two points may share an hour; one point may not
hold two overlapping windows. Another business's point, an unknown zone, or a
point on a delivery window is refused with a Hebrew 422.
"""

import uuid
from datetime import datetime

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.catalog import ProducerLocation
from app.models.product_orders import ProducerOrderWindow, ProductOrder
from app.routers import product_orders as orders_module
from app.routers.product_order_offer import UNKNOWN_POINT_DETAIL, UNKNOWN_ZONE_DETAIL
from app.schemas.product_order_offer import (
    WINDOW_PLACE_KIND_DETAIL,
    WINDOWS_OVERLAP_DETAIL,
)
from tests.conftest import auth_header, make_producer, make_user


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


def _point(db, producer, label="גבעת עדה", kind="pickup"):
    row = ProducerLocation(
        producer_id=producer.id, kind=kind, label=label, city=label, lat=32.5, lng=35.0
    )
    db.add(row)
    db.commit()
    return row


def _window(day=1, start="16:00", end="18:00", fulfilment="pickup", **place):
    return {
        "weekday": day,
        "start_time": start,
        "end_time": end,
        "fulfilment": fulfilment,
        **place,
    }


def _put(client, user, *windows):
    return client.put(
        "/producers/me/order-windows",
        json={"windows": list(windows)},
        headers=auth_header(user),
    )


def test_two_points_may_share_an_hour_and_are_saved_with_their_point(
    client, db, flag_on
):
    user, producer = _owner(db)
    north, south = _point(db, producer, "צפון"), _point(db, producer, "דרום")
    res = _put(
        client,
        user,
        _window(location_id=str(north.id)),
        _window(location_id=str(south.id)),
    )
    assert res.status_code == 200, res.text
    saved = {str(w["location_id"]) for w in res.json()["windows"]}
    assert saved == {str(north.id), str(south.id)}


def test_one_point_may_not_hold_two_overlapping_windows(client, db, flag_on):
    user, producer = _owner(db)
    north = _point(db, producer)
    res = _put(
        client,
        user,
        _window(location_id=str(north.id)),
        _window(start="17:00", end="19:00", location_id=str(north.id)),
    )
    assert res.status_code == 422
    assert WINDOWS_OVERLAP_DETAIL in res.text


def test_another_business_point_is_refused(client, db, flag_on):
    user, _ = _owner(db)
    _, other = _owner(db)
    theirs = _point(db, other)
    res = _put(client, user, _window(location_id=str(theirs.id)))
    assert res.status_code == 422
    assert res.json()["detail"] == UNKNOWN_POINT_DETAIL
    assert db.query(ProducerOrderWindow).count() == 0


def test_a_branch_is_not_a_pickup_point(client, db, flag_on):
    user, producer = _owner(db)
    branch = _point(db, producer, kind="branch")
    res = _put(client, user, _window(location_id=str(branch.id)))
    assert res.status_code == 422
    assert res.json()["detail"] == UNKNOWN_POINT_DETAIL


def test_a_zone_window_names_one_of_her_zones(client, db, flag_on):
    user, _ = _owner(db, delivery_zones=[{"name": "השרון", "delivery_days": ["שלישי"]}])
    ok = _put(client, user, _window(fulfilment="delivery", zone_name=" השרון "))
    assert ok.status_code == 200, ok.text
    assert ok.json()["windows"][0]["zone_name"] == "השרון"
    unknown = _put(client, user, _window(fulfilment="delivery", zone_name="הגליל"))
    assert unknown.status_code == 422
    assert unknown.json()["detail"] == UNKNOWN_ZONE_DETAIL


@pytest.mark.parametrize(
    "window",
    [
        _window(fulfilment="delivery", location_id=str(uuid.uuid4())),
        _window(fulfilment="pickup", zone_name="השרון"),
    ],
    ids=["point on a delivery window", "zone on a pickup window"],
)
def test_a_place_of_the_wrong_kind_is_refused(client, db, flag_on, window):
    user, _ = _owner(db)
    res = _put(client, user, window)
    assert res.status_code == 422
    assert WINDOW_PLACE_KIND_DETAIL in res.text


def test_a_window_without_a_place_saves_as_before(client, db, flag_on):
    user, _ = _owner(db)
    res = _put(client, user, _window())
    assert res.status_code == 200, res.text
    only = res.json()["windows"][0]
    assert only["location_id"] is None and only["zone_name"] is None


def test_removing_a_point_removes_its_windows(client, db, flag_on):
    user, producer = _owner(db)
    north = _point(db, producer)
    assert _put(client, user, _window(location_id=str(north.id))).status_code == 200
    db.delete(north)
    db.commit()
    assert db.query(ProducerOrderWindow).count() == 0


def test_the_database_refuses_a_point_on_a_delivery_order(db):
    _, producer = _owner(db)
    point = _point(db, producer)
    db.add(
        ProductOrder(
            producer_id=producer.id,
            customer_name="דנה",
            customer_phone="0501234567",
            fulfilment="delivery",
            slot_start=datetime(2026, 12, 8, 14),
            slot_end=datetime(2026, 12, 8, 15),
            estimated_total_agorot=1000,
            pickup_location_id=point.id,
        )
    )
    with pytest.raises(IntegrityError, match="product_orders_place_check"):
        db.flush()
    db.rollback()
