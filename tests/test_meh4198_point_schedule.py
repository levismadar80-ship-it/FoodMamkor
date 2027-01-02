"""MEH-4198 — one schedule per pickup point.

A business that takes orders on the site already says, in her order hours,
when each pickup point is open. The business page shows those days on each
point, so the point's days and the order form never disagree. A point with
no hours keeps the days written on it, and a business that takes no orders
on the site is unchanged.
"""

from datetime import date, time

import pytest

from app.config import settings
from app.models.catalog import ProducerLocation
from app.models.product_orders import ProducerOrderWindow
from _test_meh3263_order_route__common import Shop, flag_on  # noqa: F401 — fixtures

SUN, MON, TUE, WED, THU = "ראשון", "שני", "שלישי", "רביעי", "חמישי"


@pytest.fixture
def site_orders(flag_on):  # noqa: F811 — the fixture above
    """Site orders on: the flag alone."""


def _shop(db, enabled=True):
    shop = Shop(db, enabled=enabled)
    db.query(ProducerOrderWindow).filter_by(
        producer_id=shop.producer.id, fulfilment="pickup"
    ).delete()
    db.commit()
    return shop


def _point(db, shop, label, days):
    row = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label=label,
        city="חדרה",
        address="הרצל 1",
        lat=32.4,
        lng=34.9,
        location_precision="exact",
        pickup_days=days,
    )
    db.add(row)
    db.flush()
    return row


def _hours(db, shop, weekdays, location_id=None):
    for weekday in weekdays:
        db.add(
            ProducerOrderWindow(
                producer_id=shop.producer.id,
                weekday=weekday,
                start_time=time(8),
                end_time=time(12),
                fulfilment="pickup",
                location_id=location_id,
            )
        )
    db.commit()


def _points(client, shop):
    res = client.get(f"/producers/{shop.id}")
    assert res.status_code == 200, res.text
    return {
        loc["label"]: loc for loc in res.json()["locations"] if loc["kind"] == "pickup"
    }


def _weekdays(upcoming):
    # isoweekday: Monday 1 … Sunday 7 → Sunday-first 0 … 6
    return {date.fromisoformat(u["date"]).isoweekday() % 7 for u in upcoming}


def test_one_point_shows_the_days_of_the_order_hours(client, db, site_orders):
    shop = _shop(db)
    _point(db, shop, "החווה", [TUE])
    _hours(db, shop, [4])  # Thursday, no place: the shared week
    point = _points(client, shop)["החווה"]
    assert point["pickup_days"] == [THU]
    assert point["upcoming"] and _weekdays(point["upcoming"]) == {4}


def test_each_point_shows_its_own_hours_or_the_shared_week(client, db, site_orders):
    shop = _shop(db)
    own = _point(db, shop, "בחנות", [TUE])
    _point(db, shop, "בשוק", [TUE])
    _hours(db, shop, [3, 1])  # Wednesday and Monday, for every point
    _hours(db, shop, [0], location_id=own.id)  # Sunday, this point only
    points = _points(client, shop)
    assert points["בחנות"]["pickup_days"] == [SUN]
    assert points["בשוק"]["pickup_days"] == [MON, WED]


def test_a_point_with_no_hours_keeps_its_written_days(client, db, site_orders):
    shop = _shop(db)
    first = _point(db, shop, "בחנות", [TUE])
    _point(db, shop, "בשוק", [TUE, THU])
    _hours(db, shop, [0], location_id=first.id)  # no shared week at all
    points = _points(client, shop)
    assert points["בחנות"]["pickup_days"] == [SUN]
    assert points["בשוק"]["pickup_days"] == [TUE, THU]


def test_a_business_without_site_orders_is_unchanged(client, db, site_orders):
    shop = _shop(db, enabled=False)
    _point(db, shop, "החווה", [TUE])
    _hours(db, shop, [4])
    assert _points(client, shop)["החווה"]["pickup_days"] == [TUE]


def test_with_the_site_flag_off_nothing_changes(client, db, monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    shop = _shop(db)
    _point(db, shop, "החווה", [TUE])
    _hours(db, shop, [4])
    assert _points(client, shop)["החווה"]["pickup_days"] == [TUE]


def test_the_chat_names_the_days_the_page_shows(client, db, site_orders):
    from app.services import chat_business_context, order_places

    shop = _shop(db)
    _point(db, shop, "החווה", [TUE])
    _hours(db, shop, [4])
    db.refresh(shop.producer)
    days = order_places.point_days(db, shop.producer.id)
    data = chat_business_context.facts(
        shop.producer, "מתי אפשר לאסוף?", takes_site_orders=True, point_days=days
    )
    [point] = [p for p in data["pickup_points"] if p["label"] == "החווה"]
    assert point["pickup_days"] == [THU]
    # Without the order hours (a WhatsApp-only business) the written days stay.
    data = chat_business_context.facts(shop.producer, "מתי אפשר לאסוף?")
    [point] = [p for p in data["pickup_points"] if p["label"] == "החווה"]
    assert point["pickup_days"] == [TUE]


def _on_the_map(client, shop):
    rows = client.get("/producers?limit=100").json()
    rows = rows if isinstance(rows, list) else rows["items"]
    row = next(r for r in rows if r["id"] == str(shop.id))
    return {loc["label"]: loc for loc in row["locations"] if loc["kind"] == "pickup"}


def test_the_map_names_the_days_and_dates_of_the_page(client, db, site_orders):
    """MEH-4821: the map's card reads the listing; a closed date is skipped
    there too, and a point shows the days of its order hours."""
    shop = _shop(db)
    _point(db, shop, "החווה", [TUE])
    _point(db, shop, "השוק", [TUE])
    _hours(db, shop, [4])
    first = _points(client, shop)["החווה"]["upcoming"][0]["date"]
    shop.producer.special_hours = {first: {"ranges": []}}
    db.commit()
    page, card = _points(client, shop), _on_the_map(client, shop)
    assert first not in [u["date"] for u in page["החווה"]["upcoming"]]
    for label in ("החווה", "השוק"):
        assert card[label]["pickup_days"] == page[label]["pickup_days"] == [THU]
        assert card[label]["upcoming"] == page[label]["upcoming"]


def test_the_days_shown_on_the_map_are_not_saved(client, db, site_orders):
    shop = _shop(db)
    point = _point(db, shop, "החווה", [TUE])
    _hours(db, shop, [4])
    _on_the_map(client, shop)
    db.commit()
    db.expire_all()
    assert point.pickup_days == [TUE]
