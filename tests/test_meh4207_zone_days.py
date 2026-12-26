"""MEH-4207 — a delivery reaches the buyer's city only at hours that serve it.

A city in a zone with hours of its own is offered only those (as a pickup
point with its own hours is, MEH-4187). Any other city gets the shared
delivery hours on the days its delivery_areas row names; a city with no row,
or a row with no days, gets all of them. An order for an hour that does not
reach the city is refused with its own reason, and an order that did not say
its zone is stored with the zone of the hour that fits.

Every request body is schema-valid apart from what the test is about
(Regression rule 6).
"""

from datetime import UTC, datetime, time

from app.models.models import DeliveryArea
from app.models.product_orders import ProducerOrderWindow, ProductOrder
from app.schemas.schemas import DELIVERY_DAYS
from app.services import order_delivery_days as days
from app.services.product_order_slots import Slot
from app.utils.clock import ISRAEL_TZ
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop

flag_on = route.flag_on
sent = route.sent

SHARON = "השרון"
NOW = datetime.now(UTC)


def _delivers(db, shop, cities=("חדרה", "נתניה")):
    shop.producer.offers_delivery = True
    db.add_all(DeliveryArea(producer_id=shop.producer.id, city=c) for c in cities)
    shop.producer.delivery_fee = 20
    db.commit()


def _area(db, shop, city, delivery_days=None, zone=None):
    # _delivers already added the plain row for this city; this fills it in.
    row = (
        db.query(DeliveryArea).filter_by(producer_id=shop.producer.id, city=city).one()
    )
    row.delivery_days = delivery_days
    row.zone_name = zone
    db.commit()


def _zone_hours(db, shop, zone, start=18, end=20):
    shop.producer.delivery_zones = [{"name": zone, "cities": ["נתניה"]}]
    for weekday in range(7):
        db.add(
            ProducerOrderWindow(
                producer_id=shop.producer.id,
                weekday=weekday,
                start_time=time(start),
                end_time=time(end),
                fulfilment="delivery",
                zone_name=zone,
            )
        )
    db.commit()


def _delivery_slots(client, shop):
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    return [s for s in menu["slots"] if s["fulfilment"] == "delivery"]


def _day_name(start: str) -> str:
    local = datetime.fromisoformat(start.replace("Z", "+00:00"))
    if local.tzinfo is None:
        local = local.replace(tzinfo=UTC)
    return DELIVERY_DAYS[(local.astimezone(ISRAEL_TZ).weekday() + 1) % 7]


def _order(client, shop, sent, start, city, **over):
    return route.send(
        client,
        shop,
        sent,
        fulfilment="delivery",
        slot_start=start,
        delivery_city=city,
        delivery_address="הרצל 1",
        **over,
    )


def _shared_starts(slots):
    return [s["start"] for s in slots if not s.get("zone_name")]


def test_a_city_with_delivery_days_takes_shared_hours_on_those_days_only(
    client, db, flag_on, sent
):
    shop = Shop(db)
    _delivers(db, shop)
    starts = _shared_starts(_delivery_slots(client, shop))
    open_day = _day_name(starts[1])
    _area(db, shop, "חדרה", delivery_days=[open_day])
    on_day = next(s for s in starts[1:] if _day_name(s) == open_day)
    off_day = next(s for s in starts[1:] if _day_name(s) != open_day)

    refused = _order(client, shop, sent, off_day, "חדרה")
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"]["code"] == "order_slot_not_for_city"

    taken = _order(client, shop, sent, on_day, "חדרה")
    assert taken.status_code in (200, 201), taken.text


def test_a_city_with_no_row_or_no_days_takes_every_shared_hour(
    client, db, flag_on, sent
):
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", delivery_days=[])
    start = _shared_starts(_delivery_slots(client, shop))[1]
    for city in ("חדרה", "נתניה"):
        res = _order(client, shop, sent, start, city)
        assert res.status_code in (200, 201), (city, res.text)


def test_a_zone_with_its_own_hours_takes_only_those(client, db, flag_on, sent):
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", delivery_days=[], zone=SHARON)
    _zone_hours(db, shop, SHARON)
    slots = _delivery_slots(client, shop)
    zone_start = next(s["start"] for s in slots[1:] if s.get("zone_name") == SHARON)
    shared_only = next(
        s["start"]
        for s in slots[1:]
        if not s.get("zone_name")
        and not any(o["start"] == s["start"] and o.get("zone_name") for o in slots)
    )

    refused = _order(client, shop, sent, shared_only, "נתניה")
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"]["code"] == "order_slot_not_for_city"

    # The form never sends the zone: the order is stored with the zone of
    # the hour that fits the city.
    taken = _order(client, shop, sent, zone_start, "נתניה")
    assert taken.status_code in (200, 201), taken.text
    db.expire_all()
    order = db.query(ProductOrder).filter_by(producer_id=shop.producer.id).one()
    assert order.delivery_zone_name == SHARON


def test_a_city_outside_the_zone_keeps_the_shared_hours(client, db, flag_on, sent):
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", zone=SHARON)
    _zone_hours(db, shop, SHARON)
    shared = _shared_starts(_delivery_slots(client, shop))[1]
    # חדרה is in no zone: the shared hours, stored with no zone.
    res = _order(client, shop, sent, shared, "חדרה")
    assert res.status_code in (200, 201), res.text
    db.expire_all()
    order = db.query(ProductOrder).filter_by(producer_id=shop.producer.id).one()
    assert order.delivery_zone_name is None


def test_for_city_keeps_pickup_and_the_hours_that_reach_the_city():
    start = datetime(2026, 12, 8, 10)  # a Tuesday, Israel time 12:00
    shared = Slot(
        start=start,
        end=start,
        fulfilment="delivery",
        alcohol_ok=True,
        location_id=None,
        zone_name=None,
    )
    zoned = Slot(
        start=start,
        end=start,
        fulfilment="delivery",
        alcohol_ok=True,
        location_id=None,
        zone_name=SHARON,
    )
    pickup = Slot(
        start=start,
        end=start,
        fulfilment="pickup",
        alcohol_ok=True,
        location_id=None,
        zone_name=None,
    )
    in_zone = days.CityDays(zone=SHARON, days=frozenset())
    wednesday = days.CityDays(zone=None, days=frozenset({3}))
    tuesday = days.CityDays(zone=None, days=frozenset({2}))
    anywhere = days.CityDays(zone=None, days=frozenset())

    assert days.for_city([shared, zoned, pickup], in_zone, NOW) == [zoned, pickup]
    assert days.for_city([shared, zoned, pickup], wednesday, NOW) == [pickup]
    assert days.for_city([shared, zoned, pickup], tuesday, NOW) == [shared, pickup]
    assert days.for_city([shared, zoned, pickup], anywhere, NOW) == [shared, pickup]


def test_the_business_adding_an_order_may_pick_any_delivery_hour(client, db, flag_on):
    """A time she agreed by phone: the city's days do not bind her."""
    shop = Shop(db)
    _delivers(db, shop)
    starts = _shared_starts(_delivery_slots(client, shop))
    open_day = _day_name(starts[1])
    _area(db, shop, "חדרה", delivery_days=[open_day])
    off_day = next(s for s in starts[1:] if _day_name(s) != open_day)
    body = route.valid_order_payload(
        shop,
        off_day,
        None,
        fulfilment="delivery",
        delivery_city="חדרה",
        delivery_address="הרצל 1",
    )
    body.pop("code")
    res = client.post(
        "/producers/me/product-orders/manual", json=body, headers=shop.headers
    )
    assert res.status_code in (200, 201), res.text


def test_a_zone_with_no_hours_of_its_own_keeps_the_shared_hours(
    client, db, flag_on, sent
):
    """A row naming a zone with no windows (or a deleted zone): shared hours."""
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", zone="דרום")
    start = _shared_starts(_delivery_slots(client, shop))[1]
    res = _order(client, shop, sent, start, "נתניה")
    assert res.status_code in (200, 201), res.text


def test_a_row_saved_before_delivery_days_reads_its_one_day(db):
    shop = Shop(db)
    db.add(
        DeliveryArea(
            producer_id=shop.producer.id, city="קריית גת", delivery_day="ראשון"
        )
    )
    db.commit()
    # Also matched as «קרית», the way the form matches it.
    assert days.city_days(db, shop.producer.id, "קרית גת").days == frozenset({0})


def test_a_weekly_repeat_skipped_for_the_city_says_why():
    from fastapi import HTTPException

    from app.services import product_order_repeat

    reason = product_order_repeat._reason(HTTPException(409, days.NOT_FOR_CITY_DETAIL))
    assert reason == days.NOT_FOR_CITY_DETAIL["message"]
