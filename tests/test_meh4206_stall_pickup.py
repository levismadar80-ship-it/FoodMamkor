"""MEH-4206 — a market stall is a pickup place for orders, like a pickup point.

Every surface that asks "where can a customer pick up an order" reads one list
of kinds (order_places.ORDER_POINT_KINDS): the order menu, the owner's week and
its save, the date filter, the chat and the days on the business page. A
branch is still never a pickup place.
"""

from datetime import date, time

import pytest

from app.config import settings
from app.models.catalog import ProducerLocation
from app.models.product_orders import ProducerOrderWindow
from _test_meh3263_order_route__common import Shop, flag_on  # noqa: F401 — fixtures

pytestmark = pytest.mark.usefixtures("flag_on")


def _place(db, shop, label, kind):
    row = ProducerLocation(
        producer_id=shop.producer.id,
        kind=kind,
        label=label,
        city="חדרה",
        address="הרצל 1",
        lat=32.4,
        lng=34.9,
        location_precision="exact",
    )
    db.add(row)
    db.flush()
    return row


def _week(db, shop, location_id=None, hours=(8, 20), weekdays=range(7)):
    for weekday in weekdays:
        db.add(
            ProducerOrderWindow(
                producer_id=shop.producer.id,
                weekday=weekday,
                start_time=time(hours[0]),
                end_time=time(hours[1]),
                fulfilment="pickup",
                location_id=location_id,
            )
        )


def _shop(db, *kinds):
    shop = Shop(db)
    db.query(ProducerOrderWindow).filter_by(
        producer_id=shop.producer.id, fulfilment="pickup"
    ).delete()
    made = [_place(db, shop, f"מקום {i}", kind) for i, kind in enumerate(kinds)]
    _week(db, shop)
    db.commit()
    return shop, made


def _menu(client, shop):
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    slots = [s for s in menu["slots"] if s["fulfilment"] == "pickup"]
    first = slots[0]["start"]
    places = {s["location_id"] for s in slots if s["start"] == first}
    return places, {p["id"] for p in menu["pickup_points"]}


def test_one_stall_takes_the_week_as_one_point_does(client, db):
    shop, [stall] = _shop(db, "market_stand")
    places, listed = _menu(client, shop)
    assert places == {str(stall.id)}
    assert listed == {str(stall.id)}


def test_a_stall_and_a_point_are_two_places(client, db):
    shop, made = _shop(db, "pickup", "market_stand")
    places, listed = _menu(client, shop)
    assert places == listed == {str(p.id) for p in made}


def test_a_branch_is_still_not_a_pickup_place(client, db):
    shop, [stall, branch] = _shop(db, "market_stand", "branch")
    places, listed = _menu(client, shop)
    assert places == listed == {str(stall.id)}
    assert str(branch.id) not in places


def test_the_owner_week_lists_and_keeps_a_stalls_own_hours(client, db):
    shop, (point, stall) = _shop(db, "pickup", "market_stand")
    week = client.get("/producers/me/order-windows", headers=shop.headers).json()
    assert {p["id"] for p in week["pickup_points"]} == {str(point.id), str(stall.id)}
    body = {
        "windows": [
            {
                "weekday": 2,
                "start_time": "08:00",
                "end_time": "12:00",
                "fulfilment": "pickup",
                "location_id": str(stall.id),
            },
            {
                "weekday": 4,
                "start_time": "16:00",
                "end_time": "19:00",
                "fulfilment": "pickup",
            },
        ]
    }
    res = client.put("/producers/me/order-windows", json=body, headers=shop.headers)
    assert res.status_code == 200, res.text
    saved = client.get("/producers/me/order-windows", headers=shop.headers).json()
    assert {w["location_id"] for w in saved["windows"]} == {str(stall.id), None}


def test_the_date_filter_reads_a_stalls_hours(db):
    from app.services import order_date_filter

    shop, (stall,) = _shop(db, "market_stand")
    rows = order_date_filter._windows_by_producer(db, [shop.producer.id])
    pickup = [w for w in rows[shop.producer.id] if w.fulfilment == "pickup"]
    assert {w.location_id for w in pickup} == {stall.id}


def test_the_business_page_shows_a_stalls_days_from_its_hours(client, db, monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    shop = Shop(db)
    db.query(ProducerOrderWindow).filter_by(
        producer_id=shop.producer.id, fulfilment="pickup"
    ).delete()
    stall = _place(db, shop, "בשוק", "market_stand")
    stall.pickup_days = ["שלישי"]
    _week(db, shop, weekdays=[5])  # Friday only
    db.commit()
    res = client.get(f"/producers/{shop.id}")
    assert res.status_code == 200, res.text
    [row] = [loc for loc in res.json()["locations"] if loc["label"] == "בשוק"]
    assert row["pickup_days"] == ["שישי"]
    # «האיסוף הבא» (next_handover) is computed for the stall, Fridays only.
    assert row["upcoming"]
    assert {date.fromisoformat(u["date"]).isoweekday() for u in row["upcoming"]} == {5}


def test_the_chat_reads_a_stalls_days_from_its_hours(db):
    from app.services import chat_business_context, order_places

    shop = Shop(db)
    db.query(ProducerOrderWindow).filter_by(
        producer_id=shop.producer.id, fulfilment="pickup"
    ).delete()
    stall = _place(db, shop, "בשוק", "market_stand")
    stall.pickup_days = ["שלישי"]
    _week(db, shop, weekdays=[5])  # Friday only
    db.commit()
    db.refresh(shop.producer)
    data = chat_business_context.facts(
        shop.producer,
        "מתי אפשר לאסוף?",
        takes_site_orders=True,
        point_days=order_places.point_days(db, shop.producer.id),
    )
    [row] = [p for p in data["pickup_points"] if p["label"] == "בשוק"]
    assert row["pickup_days"] == ["שישי"]


def test_one_stall_leaves_its_label_off_the_owner_view(db):
    """MEH-4205 × MEH-4206: a business whose one pickup place is a market stall
    gets the same quiet owner view as one with one pickup point."""
    from app.services import order_places

    shop, [stall] = _shop(db, "market_stand")
    assert order_places.only_places(db, shop.producer) == {
        "pickup": order_places.point_text(stall)
    }
    # A stall and a pickup point are two places: every order keeps its label.
    two, _ = _shop(db, "market_stand", "pickup")
    assert "pickup" not in order_places.only_places(db, two.producer)
