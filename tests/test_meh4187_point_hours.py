"""MEH-4187 — one week for every pickup point; a point's own hours only by choice.

A pickup window with no place applies to each pickup point that has none of
its own. With no points nothing changes; a point turned into a branch stops
offering slots and is dropped from the week on the next save.
"""

from datetime import time

from app.models.catalog import ProducerLocation
from app.models.product_orders import ProducerOrderWindow
from _test_meh3263_order_route__common import Shop, flag_on  # noqa: F401 — fixtures


def _point(db, shop, label, kind="pickup"):
    row = ProducerLocation(
        producer_id=shop.producer.id, kind=kind, label=label, city="חדרה",
        address="הרצל 1", lat=32.4, lng=34.9, location_precision="exact",
    )
    db.add(row)
    db.flush()
    return row


def _week(db, shop, location_id=None, start=8, end=20):
    for weekday in range(7):
        db.add(
            ProducerOrderWindow(
                producer_id=shop.producer.id, weekday=weekday, start_time=time(start),
                end_time=time(end), fulfilment="pickup", location_id=location_id,
            )
        )


def _shop(db, points=0):
    shop = Shop(db)
    db.query(ProducerOrderWindow).filter_by(
        producer_id=shop.producer.id, fulfilment="pickup"
    ).delete()
    made = [_point(db, shop, f"נקודה {i}") for i in range(points)]
    _week(db, shop)
    db.commit()
    return shop, made


def _pickup(client, shop):
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    return [s for s in menu["slots"] if s["fulfilment"] == "pickup"], menu


def _places_at_first_hour(slots):
    first = slots[0]["start"]
    return {s["location_id"] for s in slots if s["start"] == first}


def test_no_points_keeps_slots_without_a_place(client, db, flag_on):
    shop, _ = _shop(db, points=0)
    slots, menu = _pickup(client, shop)
    assert slots and _places_at_first_hour(slots) == {None}
    assert menu["pickup_points"] == []


def test_one_point_puts_the_week_at_that_point(client, db, flag_on):
    shop, [only] = _shop(db, points=1)
    slots, _ = _pickup(client, shop)
    assert _places_at_first_hour(slots) == {str(only.id)}


def test_one_week_covers_every_point(client, db, flag_on):
    shop, points = _shop(db, points=3)
    slots, menu = _pickup(client, shop)
    assert _places_at_first_hour(slots) == {str(p.id) for p in points}
    assert len(menu["pickup_points"]) == 3


def test_a_point_with_its_own_hours_is_offered_only_at_those(client, db, flag_on):
    shop, (a, b) = _shop(db, points=2)
    _week(db, shop, location_id=b.id, start=18, end=20)  # b: evenings only
    db.commit()
    slots, _ = _pickup(client, shop)
    b_hours = {s["start"][11:16] for s in slots if s["location_id"] == str(b.id)}
    a_hours = {s["start"][11:16] for s in slots if s["location_id"] == str(a.id)}
    assert len(b_hours) == 2  # 18:00 and 19:00 Israel time, whatever the UTC text
    assert len(a_hours) > len(b_hours)


def test_a_point_turned_branch_offers_nothing(client, db, flag_on):
    shop, (a, b) = _shop(db, points=2)
    _week(db, shop, location_id=b.id, start=18, end=20)
    b.kind = "branch"
    db.commit()
    slots, _ = _pickup(client, shop)
    assert str(b.id) not in {s["location_id"] for s in slots}
    assert _places_at_first_hour(slots) == {str(a.id)}


def test_the_owner_week_lists_her_pickup_points(client, db, flag_on):
    shop, points = _shop(db, points=2)
    _point(db, shop, "סניף", kind="branch")
    db.commit()
    week = client.get("/producers/me/order-windows", headers=shop.headers).json()
    assert {p["id"] for p in week["pickup_points"]} == {str(p.id) for p in points}



def test_the_date_filter_reads_the_week_as_the_menu_does(client, db, flag_on):
    """order_date_filter (the listing's «open on this date») gets the same
    expanded week as the menu: shared hours at each point, none at a branch."""
    from app.services import order_date_filter

    shop, (a, b) = _shop(db, points=2)
    _week(db, shop, location_id=b.id, start=18, end=20)
    db.commit()

    def week():
        rows = order_date_filter._windows_by_producer(db, [shop.producer.id])
        return {(w.location_id, w.start_time.hour) for w in rows[shop.producer.id] if w.fulfilment == "pickup"}

    assert week() == {(a.id, 8), (b.id, 18)}
    b.kind = "branch"
    db.commit()
    assert week() == {(a.id, 8)}
