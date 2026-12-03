"""MEH-4157 stage B — an ordering window per pickup point or delivery zone.

A window may name one of the business's own pickup points (pickup) or one of
its delivery zones (delivery). Two points may share an hour; one point may not
hold two overlapping windows. Another business's point, an unknown zone, or a
point on a delivery window is refused with a Hebrew 422.
"""

import uuid
from datetime import datetime, time
from types import SimpleNamespace

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.catalog import ProducerLocation
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
)
from app.routers import product_orders as orders_module
from app.schemas import catalog as catalog_schemas
from app.schemas import product_order_offer as offer_schemas
from app.services.product_order_slots import SlotRules, compute_slots
from app.schemas.product_order_offer import (
    WINDOW_PLACE_KIND_DETAIL,
    WINDOWS_OVERLAP_DETAIL,
)
from tests.conftest import auth_header, make_producer, make_user


UNKNOWN_POINT = "order_window_unknown_point"
UNKNOWN_ZONE = "order_window_unknown_zone"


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


def _order_fields(model, producer, fulfilment):
    fields = {
        "producer_id": producer.id,
        "customer_name": "דנה",
        "customer_phone": "0501234567",
        "fulfilment": fulfilment,
    }
    if model is ProductOrder:
        fields.update(
            slot_start=datetime(2026, 12, 8, 14),
            slot_end=datetime(2026, 12, 8, 15),
            estimated_total_agorot=1000,
        )
    else:
        fields.update(items=[], last_slot_start=datetime(2026, 12, 8, 14))
    return fields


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
    assert res.json()["detail"]["code"] == UNKNOWN_POINT
    assert db.query(ProducerOrderWindow).count() == 0


def test_a_window_at_her_branch_is_dropped_not_refused(client, db, flag_on):
    # MEH-4187: a point she turned into a branch must not block her next save.
    user, producer = _owner(db)
    branch = _point(db, producer, kind="branch")
    res = _put(client, user, _window(location_id=str(branch.id)), _window(day=2))
    assert res.status_code == 200, res.text
    assert [w["location_id"] for w in res.json()["windows"]] == [None]


def test_a_zone_window_names_one_of_her_zones(client, db, flag_on):
    user, _ = _owner(db, delivery_zones=[{"name": "השרון", "delivery_days": ["שלישי"]}])
    ok = _put(client, user, _window(fulfilment="delivery", zone_name=" השרון "))
    assert ok.status_code == 200, ok.text
    assert ok.json()["windows"][0]["zone_name"] == "השרון"
    unknown = _put(client, user, _window(fulfilment="delivery", zone_name="הגליל"))
    assert unknown.status_code == 422
    assert unknown.json()["detail"]["code"] == UNKNOWN_ZONE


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
            **_order_fields(ProductOrder, producer, "delivery"),
            pickup_location_id=point.id,
        )
    )
    with pytest.raises(IntegrityError, match="product_orders_place_check"):
        db.flush()
    db.rollback()


def test_the_admin_on_behalf_route_refuses_another_business_point(client, db, flag_on):
    _, producer = _owner(db)
    db.add(
        ProducerOrderSettings(producer_id=producer.id, business_id_number="512345678")
    )
    _, other = _owner(db)
    theirs = _point(db, other)
    admin = make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")
    res = client.put(
        f"/admin/producers/{producer.id}/orders-on-behalf",
        json={
            "enabled": True,
            "owner_consent": True,
            "week": {"windows": [_window(location_id=str(theirs.id))]},
        },
        headers=auth_header(admin),
    )
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == UNKNOWN_POINT
    assert db.query(ProducerOrderWindow).count() == 0


def test_an_id_that_is_no_point_at_all_is_a_422_not_a_500(client, db, flag_on):
    user, _ = _owner(db)
    res = _put(client, user, _window(location_id=str(uuid.uuid4())))
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == UNKNOWN_POINT


def test_a_padded_zone_name_of_the_full_length_is_stripped_first(client, db, flag_on):
    name = "א" * 40
    user, _ = _owner(db, delivery_zones=[{"name": name, "delivery_days": ["שלישי"]}])
    res = _put(client, user, _window(fulfilment="delivery", zone_name=f"  {name}  "))
    assert res.status_code == 200, res.text
    assert res.json()["windows"][0]["zone_name"] == name


def test_two_business_wide_delivery_windows_that_overlap_are_still_refused(
    client, db, flag_on
):
    # Sorting on str(None) once put a zone literally named "None" in the same
    # lane as no zone, and an interleaved zone window hid the overlap.
    user, _ = _owner(db, delivery_zones=[{"name": "None", "delivery_days": ["שני"]}])
    res = _put(
        client,
        user,
        _window(fulfilment="delivery"),
        _window(fulfilment="delivery", start="16:30", end="17:00", zone_name="None"),
        _window(fulfilment="delivery", start="17:00", end="19:00"),
    )
    assert res.status_code == 422
    assert WINDOWS_OVERLAP_DETAIL in res.text


def test_two_windows_without_a_place_at_one_hour_offer_that_slot_once():
    rules = SlotRules(slot_minutes=60, lead_time_hours=0, shabbat_observant=False)
    one_hour = {"weekday": 1, "start_time": time(16), "end_time": time(17)}
    north = SimpleNamespace(fulfilment="pickup", **one_hour)
    south = SimpleNamespace(fulfilment="pickup", **one_hour)
    now = datetime(2026, 11, 15, 8, 0)
    slots = compute_slots([north, south], rules, now, horizon=7)
    assert len(slots) == 1


@pytest.mark.parametrize(
    ("table", "fulfilment", "place"),
    [
        ("product_orders", "pickup", {"delivery_zone_name": "השרון"}),
        ("product_order_repeats", "delivery", {"pickup_location_id": "point"}),
    ],
    ids=["zone on a pickup order", "point on a delivery repeat"],
)
def test_the_database_refuses_a_crossed_place(db, table, fulfilment, place):
    _, producer = _owner(db)
    point = _point(db, producer)
    values = {k: (point.id if v == "point" else v) for k, v in place.items()}
    model = ProductOrder if table == "product_orders" else ProductOrderRepeat
    db.add(model(**_order_fields(model, producer, fulfilment), **values))
    with pytest.raises(IntegrityError, match=f"{table}_place_check"):
        db.flush()
    db.rollback()


def test_the_database_refuses_a_point_on_a_delivery_window(db):
    _, producer = _owner(db)
    point = _point(db, producer)
    db.add(
        ProducerOrderWindow(
            producer_id=producer.id,
            weekday=1,
            start_time=time(16),
            end_time=time(18),
            fulfilment="delivery",
            location_id=point.id,
        )
    )
    with pytest.raises(IntegrityError, match="producer_order_windows_place_check"):
        db.flush()
    db.rollback()


def test_an_order_outlives_its_point(db):
    _, producer = _owner(db)
    point = _point(db, producer)
    order = ProductOrder(
        **_order_fields(ProductOrder, producer, "pickup"),
        pickup_location_id=point.id,
    )
    db.add(order)
    db.commit()
    db.delete(point)
    db.commit()
    db.refresh(order)
    assert order.pickup_location_id is None


def test_the_zone_name_cap_matches_the_zone_editor():
    assert offer_schemas.ZONE_NAME_MAX == catalog_schemas.ZONE_NAME_MAX
