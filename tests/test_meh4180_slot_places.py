"""MEH-4180 — a slot and an order carry their pickup point or delivery zone.

Two points at one hour are two slots in the order menu; an order sent for the
second point is stored at the second point, with the point's text kept on the
order; a weekly repeat goes to the same point every week.
"""

import uuid
from datetime import UTC, datetime, time, timedelta
from types import SimpleNamespace

import pytest

from app.models.catalog import ProducerLocation
from app.models.email_outbox import EmailOutbox
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import ProducerOrderWindow, ProductOrder
from app.routers import product_order_offer as offer_router
from app.services import product_order_create as create_service
from app.services import product_order_repeat as rep
from app.services import product_order_views as views
from app.services.product_order_slots import SlotRules, compute_slots
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent,
    stored_order,
    valid_order_payload,
)
from tests.conftest import auth_header, make_user

_START = datetime.now(UTC).replace(tzinfo=None, microsecond=0)


class _Clock:
    now = _START


@pytest.fixture(autouse=True)
def _one_clock(monkeypatch):
    _Clock.now = _START
    monkeypatch.setattr(offer_router, "utc_now", lambda: _Clock.now)
    monkeypatch.setattr(create_service, "utc_now", lambda: _Clock.now)
    monkeypatch.setattr(rep, "utc_now", lambda: _Clock.now)


def _point(db, shop, label, address, precision="exact"):
    row = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label=label,
        address=address,
        city="חדרה",
        lat=32.4,
        lng=34.9,
        location_precision=precision,
    )
    db.add(row)
    db.flush()
    return row


def _two_point_shop(db):
    """A shop whose pickup windows are two points, both 08:00–20:00 daily."""
    shop = Shop(db)
    db.query(ProducerOrderWindow).filter_by(
        producer_id=shop.producer.id, fulfilment="pickup"
    ).delete()
    north = _point(db, shop, "צפון", "הרצל 1")
    south = _point(db, shop, "דרום", "הגפן 2")
    for point in (north, south):
        for weekday in range(7):
            db.add(
                ProducerOrderWindow(
                    producer_id=shop.producer.id,
                    weekday=weekday,
                    start_time=time(8),
                    end_time=time(20),
                    fulfilment="pickup",
                    location_id=point.id,
                )
            )
    db.commit()
    return shop, north, south


def _menu(client, shop):
    return client.get(f"/producers/{shop.id}/order-menu").json()


def _pickup_slots(menu):
    return [s for s in menu["slots"] if s["fulfilment"] == "pickup"]


def _send(client, shop, sent, start, headers=None, **over):
    body = valid_order_payload(shop, start, code_for(client, shop, sent), **over)
    return client.post("/product-orders", json=body, headers=headers or {})


def _orders(db, shop):
    db.expire_all()
    return (
        db.query(ProductOrder)
        .filter_by(producer_id=shop.producer.id)
        .order_by(ProductOrder.slot_start)
        .all()
    )


# --- slots -------------------------------------------------------------------------


RULES = SlotRules(slot_minutes=60, lead_time_hours=0, shabbat_observant=False)
NOW = datetime(2026, 11, 15, 8, 0)
ONE_HOUR = {"weekday": 1, "start_time": time(16), "end_time": time(17)}


def test_two_points_at_one_hour_are_two_slots_each_with_its_point():
    north, south = uuid.uuid4(), uuid.uuid4()
    windows = [
        SimpleNamespace(fulfilment="pickup", location_id=north, zone_name=None, **ONE_HOUR),
        SimpleNamespace(fulfilment="pickup", location_id=south, zone_name=None, **ONE_HOUR),
    ]
    slots = compute_slots(windows, RULES, NOW, horizon=7)
    assert sorted(str(s.location_id) for s in slots) == sorted([str(north), str(south)])
    assert len({s.start for s in slots}) == 1


def test_two_zones_at_one_hour_are_two_slots():
    windows = [
        SimpleNamespace(fulfilment="delivery", location_id=None, zone_name=z, **ONE_HOUR)
        for z in ("השרון", "הצפון")
    ]
    slots = compute_slots(windows, RULES, NOW, horizon=7)
    assert sorted(s.zone_name for s in slots) == ["הצפון", "השרון"]


def test_one_point_twice_at_one_hour_is_one_slot():
    point = uuid.uuid4()
    windows = [
        SimpleNamespace(fulfilment="pickup", location_id=point, zone_name=None, **ONE_HOUR)
        for _ in range(2)
    ]
    assert len(compute_slots(windows, RULES, NOW, horizon=7)) == 1


# --- the menu ----------------------------------------------------------------------


def test_the_menu_gives_each_point_its_own_slot_and_lists_the_points(client, db, flag_on):
    shop, north, south = _two_point_shop(db)
    menu = _menu(client, shop)
    slots = _pickup_slots(menu)
    first_hour = slots[0]["start"]
    at_first = {s["location_id"] for s in slots if s["start"] == first_hour}
    assert at_first == {str(north.id), str(south.id)}
    assert {p["id"] for p in menu["pickup_points"]} == {str(north.id), str(south.id)}
    assert {p["label"] for p in menu["pickup_points"]} == {"צפון", "דרום"}


def test_the_menu_keeps_an_approximate_points_street_off(client, db, flag_on):
    shop, north, south = _two_point_shop(db)
    south.location_precision = "approximate"
    db.commit()
    points = {p["id"]: p for p in _menu(client, shop)["pickup_points"]}
    assert points[str(south.id)]["address"] is None
    assert points[str(north.id)]["address"] == "הרצל 1"


def test_a_menu_without_point_windows_lists_no_points(client, db, flag_on):
    shop = Shop(db)
    menu = _menu(client, shop)
    assert menu["pickup_points"] == []
    assert all(s["location_id"] is None for s in menu["slots"])


# --- the order ---------------------------------------------------------------------


def _second_hour_at(menu, point):
    return [s for s in _pickup_slots(menu) if s["location_id"] == str(point.id)][1]


def test_an_order_at_the_second_point_is_stored_there(client, db, flag_on, sent):
    shop, _north, south = _two_point_shop(db)
    slot = _second_hour_at(_menu(client, shop), south)
    res = _send(client, shop, sent, slot["start"], pickup_location_id=str(south.id))
    assert res.status_code == 201, res.text
    assert res.json()["place_label"] == "דרום, הגפן 2, חדרה"
    [order] = _orders(db, shop)
    assert order.pickup_location_id == south.id
    assert order.place_label == "דרום, הגפן 2, חדרה"


def test_a_point_with_no_slot_at_that_hour_is_refused(client, db, flag_on, sent):
    shop, _north, south = _two_point_shop(db)
    slot = _second_hour_at(_menu(client, shop), south)
    res = _send(client, shop, sent, slot["start"], pickup_location_id=str(uuid.uuid4()))
    assert res.status_code == 409, res.text
    assert _orders(db, shop) == []


def test_a_form_without_a_place_and_two_points_stores_no_point(client, db, flag_on, sent):
    shop, _north, south = _two_point_shop(db)
    slot = _second_hour_at(_menu(client, shop), south)
    res = _send(client, shop, sent, slot["start"])
    assert res.status_code == 201, res.text
    [order] = _orders(db, shop)
    assert order.pickup_location_id is None and order.place_label is None


def test_a_form_without_a_place_and_one_point_stores_that_point(client, db, flag_on, sent):
    shop, north, south = _two_point_shop(db)
    db.query(ProducerOrderWindow).filter_by(location_id=north.id).delete()
    db.commit()
    slot = _second_hour_at(_menu(client, shop), south)
    assert _send(client, shop, sent, slot["start"]).status_code == 201
    [order] = _orders(db, shop)
    assert order.pickup_location_id == south.id


def test_an_approximate_point_keeps_its_street_off_the_order(client, db, flag_on, sent):
    shop, _north, south = _two_point_shop(db)
    south.location_precision = "approximate"
    db.commit()
    slot = _second_hour_at(_menu(client, shop), south)
    _send(client, shop, sent, slot["start"], pickup_location_id=str(south.id))
    [order] = _orders(db, shop)
    assert order.place_label == "דרום, חדרה"


def test_an_order_keeps_its_point_text_after_the_point_is_removed(client, db, flag_on, sent):
    shop, _north, south = _two_point_shop(db)
    slot = _second_hour_at(_menu(client, shop), south)
    _send(client, shop, sent, slot["start"], pickup_location_id=str(south.id))
    db.delete(south)
    db.commit()
    [order] = _orders(db, shop)
    assert order.pickup_location_id is None
    assert order.place_label == "דרום, הגפן 2, חדרה"
    listed = client.get("/producers/me/product-orders", headers=shop.headers).json()
    assert [o["place_label"] for o in listed["orders"]] == ["דרום, הגפן 2, חדרה"]


def _propose(client, shop, order_id, start):
    return client.post(
        f"/producers/me/product-orders/{order_id}/propose-change",
        json={"slot_start": start, "note": "מועד אחר"},
        headers=shop.headers,
    )


def test_a_new_hour_is_proposed_at_the_orders_own_point(client, db, flag_on, sent):
    shop, north, south = _two_point_shop(db)
    for weekday in range(7):  # an evening hour that only the north point opens
        db.add(
            ProducerOrderWindow(
                producer_id=shop.producer.id,
                weekday=weekday,
                start_time=time(21),
                end_time=time(22),
                fulfilment="pickup",
                location_id=north.id,
            )
        )
    db.commit()
    menu = _menu(client, shop)
    slot = _second_hour_at(menu, south)
    order_id = _send(
        client, shop, sent, slot["start"], pickup_location_id=str(south.id)
    ).json()["id"]
    south_hours = {s["start"] for s in _pickup_slots(menu) if s["location_id"] == str(south.id)}
    north_only = next(
        s for s in _pickup_slots(menu)
        if s["location_id"] == str(north.id) and s["start"] not in south_hours
    )
    # Refused: the buyer would be sent to the south point at an hour it is closed.
    refused = _propose(client, shop, order_id, north_only["start"])
    assert refused.status_code == 409, refused.text
    south_later = [s for s in _pickup_slots(menu) if s["location_id"] == str(south.id)][3]
    assert _propose(client, shop, order_id, south_later["start"]).status_code == 200


# --- the weekly repeat -------------------------------------------------------------


def test_a_weekly_repeat_goes_to_the_same_point(client, db, flag_on, sent):
    shop, _north, south = _two_point_shop(db)
    buyer = make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")
    slot = _second_hour_at(_menu(client, shop), south)
    res = _send(
        client,
        shop,
        sent,
        slot["start"],
        headers=auth_header(buyer),
        pickup_location_id=str(south.id),
        repeat_weekly=True,
    )
    assert res.status_code == 201, res.text
    db.expire_all()
    [repeat] = db.query(ProductOrderRepeat).filter_by(producer_id=shop.producer.id).all()
    assert repeat.pickup_location_id == south.id
    _Clock.now = repeat.last_slot_start + timedelta(minutes=1)
    assert rep.run_due(db, now=_Clock.now).made == 1
    first, made = _orders(db, shop)
    assert made.pickup_location_id == south.id
    assert made.place_label == first.place_label


@pytest.mark.parametrize("by_admin", [False, True])
def test_deleting_the_point_stops_its_weekly_repeats(client, db, flag_on, sent, by_admin):
    """MEH-4467: the FK empties the repeat's point, and next week's order went
    to whichever point is open at that hour. A repeat at another point goes on."""
    shop, north, south = _two_point_shop(db)
    menu = _menu(client, shop)
    for point in (north, south):
        buyer = make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")
        res = _send(
            client, shop, sent, _second_hour_at(menu, point)["start"],
            headers=auth_header(buyer), pickup_location_id=str(point.id), repeat_weekly=True,
        )
        assert res.status_code == 201, res.text
    if by_admin:
        url = f"/admin/producers/{shop.id}/locations/{south.id}"
        headers = auth_header(make_user(db, email="a@example.com", role="admin"))
    else:
        url, headers = f"/producers/me/locations/{south.id}", shop.headers
    north_id = north.id
    assert client.delete(url, headers=headers).status_code == 204
    db.expire_all()
    rows = db.query(ProductOrderRepeat).filter_by(producer_id=shop.producer.id).all()
    assert {(r.pickup_location_id, r.state, r.stopped_by) for r in rows} == {
        (north_id, "active", None),
        (None, "stopped", "business"),
    }
    [mail] = db.query(EmailOutbox).filter_by(kind="order_repeat_stopped_buyer").all()
    assert "עצר את ההזמנה הקבועה" in mail.body
    _Clock.now = max(r.last_slot_start for r in rows) + timedelta(minutes=1)
    assert rep.run_due(db, now=_Clock.now).made == 1
    assert [o.pickup_location_id for o in _orders(db, shop)].count(north_id) == 2
    assert len(_orders(db, shop)) == 3


# --- where the buyer picks up --------------------------------------------------------


def test_a_confirmed_order_is_picked_up_at_its_point_not_the_primary(db):
    shop, _north, south = _two_point_shop(db)
    db.add(
        ProducerLocation(
            producer_id=shop.producer.id,
            kind="branch",
            is_primary=True,
            address="הראשי 9",
            city="חיפה",
        )
    )
    order = stored_order(db, shop, status="confirmed", pickup_location_id=south.id)
    # MEH-4186 pilot: by its name too, as the buyer picked it.
    assert views.pickup_address(db, order) == "דרום, הגפן 2, חדרה"


def test_a_point_that_keeps_its_street_off_the_site_still_gives_its_name(db):
    """MEH-4186 pilot: an approximate point gave the buyer «חיפה» alone, so the
    approved order never said where to collect."""
    shop = Shop(db)
    point = _point(db, shop, "צרכניית כרמל", "חורב 5", precision="approximate")
    order = stored_order(db, shop, status="confirmed", pickup_location_id=point.id)
    assert views.pickup_address(db, order) == "צרכניית כרמל, חדרה"


def test_a_confirmed_order_whose_point_is_gone_reads_its_kept_text(db):
    shop, _north, _south = _two_point_shop(db)
    order = stored_order(db, shop, status="confirmed", place_label="דרום, הגפן 2, חדרה")
    assert views.pickup_address(db, order) == "דרום, הגפן 2, חדרה"
