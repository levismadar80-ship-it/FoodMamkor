"""MEH-4196 — the business's cap per slot counts per pickup point.

«עד כמה הזמנות בכל מועד» used to count every order at one hour together, so
orders at point A closed the same hour at point B. Now each point (and each
delivery zone) has the cap of its own. An order with no place (from before
MEH-4180) still counts at every place of its hour, and a business with no
points is unchanged.
"""

from datetime import UTC, datetime

from app.models.catalog import ProducerLocation
from app.services.order_places import NO_PLACE, SlotLoad, place_key
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    OTHER_PHONE,
    Shop,
    flag_on,
    send,
    sent,
    stored_order,
)


def _shop(db, points, **settings):
    shop = Shop(db, **settings)
    made = []
    for i in range(points):
        row = ProducerLocation(
            producer_id=shop.producer.id,
            kind="pickup",
            label=f"נקודה {i}",
            city="חדרה",
            address="הרצל 1",
            lat=32.4,
            lng=34.9,
            location_precision="exact",
        )
        db.add(row)
        made.append(row)
    db.commit()
    return shop, made


def _pickup(client, shop):
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    return [s for s in menu["slots"] if s["fulfilment"] == "pickup"]


def _second_hour(slots):
    starts = sorted({s["start"] for s in slots})
    return starts[1]  # not the first: it may start within the hour


def _places_at(slots, start):
    return {s["location_id"] for s in slots if s["start"] == start}


def test_an_order_at_one_point_leaves_the_same_hour_open_at_the_other(
    client, db, flag_on, sent
):
    shop, (a, b) = _shop(db, points=2, auto_confirm=False, auto_confirm_slot_cap=1)
    start = _second_hour(_pickup(client, shop))
    res = send(client, shop, sent, slot_start=start, pickup_location_id=str(a.id))
    assert res.status_code == 201, res.text
    assert _places_at(_pickup(client, shop), start) == {str(b.id)}
    # And B still takes its own order at that hour; then the hour is full at both.
    second = send(
        client,
        shop,
        sent,
        slot_start=start,
        pickup_location_id=str(b.id),
        phone=OTHER_PHONE,
    )
    assert second.status_code == 201, second.text
    assert _places_at(_pickup(client, shop), start) == set()


def test_without_points_the_cap_is_per_hour_as_before(client, db, flag_on, sent):
    shop, _ = _shop(db, points=0, auto_confirm=False, auto_confirm_slot_cap=1)
    start = _second_hour(_pickup(client, shop))
    assert send(client, shop, sent, slot_start=start).status_code == 201
    assert _places_at(_pickup(client, shop), start) == set()


def test_an_order_with_no_place_fills_the_hour_at_every_point(client, db, flag_on):
    shop, (a, b) = _shop(db, points=2, auto_confirm=False, auto_confirm_slot_cap=1)
    start = _second_hour(_pickup(client, shop))
    when = datetime.fromisoformat(start.replace("Z", "+00:00"))
    stored_order(
        db, shop, slot_start=when, slot_end=when.replace(hour=(when.hour + 1) % 24)
    )
    assert _places_at(_pickup(client, shop), start) == set()


def test_auto_confirm_counts_at_the_orders_own_point(client, db, flag_on, sent):
    shop, (a, b) = _shop(db, points=2, auto_confirm=True, auto_confirm_slot_cap=1)
    start = _second_hour(_pickup(client, shop))
    first = send(
        client, shop, sent, slot_start=start, pickup_location_id=str(a.id)
    ).json()
    second = send(
        client,
        shop,
        sent,
        slot_start=start,
        pickup_location_id=str(b.id),
        phone=OTHER_PHONE,
    ).json()
    assert first["status"] == "confirmed"
    assert second["status"] == "confirmed"


def test_slot_load_rules():
    nine, ten = datetime(2026, 12, 4, 7, tzinfo=UTC), datetime(2026, 12, 4, 8, tzinfo=UTC)
    a, b = place_key("a", None), place_key("b", None)
    north, south = place_key(None, "צפון"), place_key(None, "דרום")
    load = SlotLoad(
        [
            (nine, "pickup", "a", None, 2),
            (nine, "pickup", "b", None, 1),
            (nine, "pickup", None, None, 1),  # an old pickup with no point
            (nine, "delivery", None, None, 1),  # a delivery with no zone
            (nine, "delivery", None, "צפון", 1),
            (ten, "pickup", "a", None, 1),
        ]
    )
    assert load.taken(nine, "pickup", a) == 3  # its own 2 + the pickup with no point
    assert (
        load.taken(nine, "pickup", b) == 2
    )  # the zoneless delivery does not count here
    assert load.taken(nine, "delivery", north) == 2  # its own + the zoneless delivery
    assert load.taken(nine, "delivery", south) == 1
    assert (
        load.taken(nine, "pickup", NO_PLACE) == 6
    )  # a slot with no place counts the hour
    assert load.taken(ten, "pickup", b) == 0
    assert north == ("", "צפון")


def test_the_listing_date_filter_counts_per_point(db):
    from datetime import timedelta

    from app.services import order_date_filter

    shop, (a, b) = _shop(db, points=2, auto_confirm=False, auto_confirm_slot_cap=1)
    when = datetime(2026, 12, 4, 7, tzinfo=UTC)
    stored_order(
        db,
        shop,
        slot_start=when,
        slot_end=when + timedelta(hours=1),
        pickup_location_id=a.id,
    )
    loads = order_date_filter._loads(
        db, {shop.producer.id: 1}, datetime(2026, 12, 3, 22, tzinfo=UTC), datetime(2026, 12, 4, 22, tzinfo=UTC)
    )
    assert loads[shop.producer.id].taken(when, "pickup", place_key(a.id, None)) == 1
    assert loads[shop.producer.id].taken(when, "pickup", place_key(b.id, None)) == 0
