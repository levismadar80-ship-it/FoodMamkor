"""MEH-4197 — a delivery zone renamed or deleted keeps the business's order
hours working.

Order windows, weekly repeats and orders name their zone
(producer_order_windows.zone_name, MEH-4157 stage B). The zone writer
(services/delivery_zones.py) now carries them along: a rename moves them to
the new name, a zone that is gone leaves them business-wide. Windows written
before this card are read as business-wide when their zone is gone, so the
owner's next save of her hours passes instead of the 422 «אזור המשלוח לא
נמצא».

Every request body is schema-valid apart from what the test is about
(Regression rule 6).
"""

import uuid
from datetime import datetime, time, timedelta

import pytest

from app.config import settings
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import ProducerOrderWindow, ProductOrder
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user

SHARON = "השרון"
GALIL = "הגליל"


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _owner(db):
    producer = make_producer(
        db, name=f"משק {uuid.uuid4().hex[:6]}", by_arrangement=True
    )
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _zone(name, cities, previous_name=None):
    zone = {"name": name, "cities": cities, "delivery_days": ["שלישי"]}
    if previous_name is not None:
        zone["previous_name"] = previous_name
    return zone


def _save_zones(client, user, zones, offers_delivery=True):
    res = client.put(
        "/producers/me",
        json={
            "offers_delivery": offers_delivery,
            "delivery_nationwide": False,
            "delivery_zones": zones,
        },
        headers=auth_header(user),
    )
    assert res.status_code == 200, res.text
    return res


def _window(db, producer, zone_name, day=1):
    db.add(
        ProducerOrderWindow(
            producer_id=producer.id,
            weekday=day,
            start_time=time(16),
            end_time=time(18),
            fulfilment="delivery",
            zone_name=zone_name,
        )
    )
    db.commit()


def _order(db, producer, zone_name, *, status="confirmed", days=3):
    start = utc_now().replace(microsecond=0) + timedelta(days=days)
    row = ProductOrder(
        producer_id=producer.id,
        customer_name="דנה",
        customer_phone="0501234567",
        fulfilment="delivery",
        slot_start=start,
        slot_end=start + timedelta(hours=1),
        estimated_total_agorot=1000,
        status=status,
        delivery_zone_name=zone_name,
    )
    db.add(row)
    db.commit()
    return row.id


def _repeat(db, producer, zone_name):
    row = ProductOrderRepeat(
        producer_id=producer.id,
        customer_name="דנה",
        customer_phone="0501234567",
        fulfilment="delivery",
        items=[],
        last_slot_start=datetime(2026, 12, 8, 14),
        delivery_zone_name=zone_name,
    )
    db.add(row)
    db.commit()
    return row.id


def _zones_of_windows(db, producer):
    db.expire_all()
    rows = db.query(ProducerOrderWindow).filter_by(producer_id=producer.id)
    return sorted((w.weekday, w.zone_name or "") for w in rows)


def _get_week(client, user):
    res = client.get("/producers/me/order-windows", headers=auth_header(user))
    assert res.status_code == 200, res.text
    return res.json()["windows"]


def _put_week(client, user, windows):
    return client.put(
        "/producers/me/order-windows",
        json={"windows": windows},
        headers=auth_header(user),
    )


def test_a_rename_moves_windows_repeats_and_open_future_orders(client, db, flag_on):
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"]), _zone(GALIL, ["כרמיאל"])])
    _window(db, producer, SHARON, day=1)
    _window(db, producer, GALIL, day=2)
    repeat_id = _repeat(db, producer, SHARON)
    future = _order(db, producer, SHARON)
    past = _order(db, producer, SHARON, days=-3)
    closed = _order(db, producer, SHARON, status="cancelled")

    _save_zones(
        client,
        user,
        [_zone("שרון וחוף", ["נתניה"], previous_name=SHARON), _zone(GALIL, ["כרמיאל"])],
    )

    assert _zones_of_windows(db, producer) == [(1, "שרון וחוף"), (2, GALIL)]
    assert db.get(ProductOrderRepeat, repeat_id).delivery_zone_name == "שרון וחוף"
    assert db.get(ProductOrder, future).delivery_zone_name == "שרון וחוף"
    # An order already handed over, or cancelled, keeps the name it was placed with.
    assert db.get(ProductOrder, past).delivery_zone_name == SHARON
    assert db.get(ProductOrder, closed).delivery_zone_name == SHARON
    # The owner's hours screen sends back what it read: the save passes.
    assert _put_week(client, user, _get_week(client, user)).status_code == 200


def test_deleting_one_of_many_zones_leaves_its_windows_business_wide(
    client, db, flag_on
):
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"]), _zone(GALIL, ["כרמיאל"])])
    _window(db, producer, SHARON, day=1)
    _window(db, producer, GALIL, day=2)
    repeat_id = _repeat(db, producer, SHARON)
    future = _order(db, producer, SHARON)

    _save_zones(client, user, [_zone(GALIL, ["כרמיאל"])])

    assert _zones_of_windows(db, producer) == [(1, ""), (2, GALIL)]
    assert db.get(ProductOrderRepeat, repeat_id).delivery_zone_name is None
    # An order keeps the zone it was placed in; only the standing setup moves.
    assert db.get(ProductOrder, future).delivery_zone_name == SHARON
    assert _put_week(client, user, _get_week(client, user)).status_code == 200


def test_a_rename_without_the_previous_name_reads_as_delete_and_add(
    client, db, flag_on
):
    # An editor that does not send previous_name (an open tab from before this
    # card): the old zone is gone, so its windows are business-wide, not stale.
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"])])
    _window(db, producer, SHARON)
    _save_zones(client, user, [_zone("שרון וחוף", ["נתניה"])])
    assert _zones_of_windows(db, producer) == [(1, "")]


def test_turning_delivery_off_clears_every_zone_window(client, db, flag_on):
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"]), _zone(GALIL, ["כרמיאל"])])
    _window(db, producer, SHARON, day=1)
    _window(db, producer, GALIL, day=2)
    _save_zones(client, user, [], offers_delivery=False)
    assert _zones_of_windows(db, producer) == [(1, ""), (2, "")]


def test_a_save_without_zones_leaves_the_windows_alone(client, db, flag_on):
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"])])
    _window(db, producer, SHARON)
    res = client.put(
        "/producers/me", json={"description": "חלב עזים"}, headers=auth_header(user)
    )
    assert res.status_code == 200, res.text
    assert _zones_of_windows(db, producer) == [(1, SHARON)]


def test_a_window_whose_zone_is_already_gone_reads_business_wide(client, db, flag_on):
    # A row written before this card, whose zone was deleted then: the GET
    # shows no zone, the menu offers no dead zone, and the save passes.
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(GALIL, ["כרמיאל"])])
    _window(db, producer, "אזור שנמחק", day=1)
    _window(db, producer, GALIL, day=2)

    week = _get_week(client, user)
    assert sorted((w["weekday"], w["zone_name"]) for w in week) == [
        (1, None),
        (2, GALIL),
    ]
    assert _put_week(client, user, week).status_code == 200
    assert _zones_of_windows(db, producer) == [(1, ""), (2, GALIL)]


def test_two_zones_swapping_names_swap_their_windows(client, db, flag_on):
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"]), _zone(GALIL, ["כרמיאל"])])
    _window(db, producer, SHARON, day=1)
    _window(db, producer, GALIL, day=2)
    _save_zones(
        client,
        user,
        [
            _zone(GALIL, ["נתניה"], previous_name=SHARON),
            _zone(SHARON, ["כרמיאל"], previous_name=GALIL),
        ],
    )
    assert _zones_of_windows(db, producer) == [(1, GALIL), (2, SHARON)]


def test_a_chain_of_renames_moves_each_zone_once(client, db, flag_on):
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"]), _zone(GALIL, ["כרמיאל"])])
    _window(db, producer, SHARON, day=1)
    _window(db, producer, GALIL, day=2)
    _save_zones(
        client,
        user,
        [
            _zone(GALIL, ["נתניה"], previous_name=SHARON),
            _zone("העמק", ["כרמיאל"], previous_name=GALIL),
        ],
    )
    assert _zones_of_windows(db, producer) == [(1, GALIL), (2, "העמק")]


def test_a_rename_onto_a_deleted_zones_name_keeps_only_its_own_windows(
    client, db, flag_on
):
    user, producer = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"]), _zone(GALIL, ["כרמיאל"])])
    _window(db, producer, SHARON, day=1)
    _window(db, producer, GALIL, day=2)
    # השרון is deleted and הגליל takes its name: day 2 follows, day 1 is freed.
    _save_zones(client, user, [_zone(SHARON, ["כרמיאל"], previous_name=GALIL)])
    assert _zones_of_windows(db, producer) == [(1, ""), (2, SHARON)]


def test_previous_name_is_not_stored_or_returned(client, db, flag_on):
    user, _ = _owner(db)
    _save_zones(client, user, [_zone(SHARON, ["נתניה"])])
    res = _save_zones(client, user, [_zone(GALIL, ["נתניה"], previous_name=SHARON)])
    assert [set(z) & {"previous_name"} for z in res.json()["delivery_zones"]] == [set()]
