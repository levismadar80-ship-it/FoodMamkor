"""MEH-4186 — a delivery at the shared hours still names its city's zone.

The owner's hours card writes only shared delivery hours (zone_name is
always null there), so before MEH-4186 a delivery to a city in a zone with no
hours of its own was stored with no place label at all: the order card and
the day sheet could not say which zone it goes to, and the driver's list was
one undivided group. The label now comes from the buyer's city; the zone
column stays the slot's, because the cap per slot, a change of time and a
weekly repeat match orders to slots by it.

Every request body is schema-valid apart from what the test is about
(Regression rule 6).
"""

from app.models.product_orders import ProductOrder
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop
from tests.test_meh4207_zone_days import (
    SHARON,
    _area,
    _delivers,
    _delivery_slots,
    _order,
    _shared_starts,
    _zone_hours,
)

flag_on = route.flag_on
sent = route.sent

CARMEL = "הכרמל"


def _stored(db, shop):
    db.expire_all()
    return db.query(ProductOrder).filter_by(producer_id=shop.producer.id).one()


def test_a_delivery_at_shared_hours_is_labelled_with_its_city_zone(
    client, db, flag_on, sent
):
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", zone=CARMEL)
    start = _shared_starts(_delivery_slots(client, shop))[1]

    res = _order(client, shop, sent, start, "נתניה")
    assert res.status_code in (200, 201), res.text
    order = _stored(db, shop)
    assert order.place_label == CARMEL
    # The slot's own zone: none (the shared hours), so slot matching is unchanged.
    assert order.delivery_zone_name is None


def test_a_delivery_to_a_city_in_no_zone_has_no_label(client, db, flag_on, sent):
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", zone=CARMEL)
    start = _shared_starts(_delivery_slots(client, shop))[1]

    res = _order(client, shop, sent, start, "חדרה")
    assert res.status_code in (200, 201), res.text
    order = _stored(db, shop)
    assert order.place_label is None
    assert order.delivery_zone_name is None


def test_a_pickup_order_takes_no_zone_label(client, db, flag_on, sent):
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", zone=CARMEL)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    start = next(s["start"] for s in menu["slots"][1:] if s["fulfilment"] == "pickup")

    res = route.send(client, shop, sent, fulfilment="pickup", slot_start=start)
    assert res.status_code in (200, 201), res.text
    assert _stored(db, shop).place_label is None


def test_a_zone_with_its_own_hours_keeps_its_slot_zone(client, db, flag_on, sent):
    shop = Shop(db)
    _delivers(db, shop)
    _area(db, shop, "נתניה", delivery_days=[], zone=SHARON)
    _zone_hours(db, shop, SHARON)
    start = next(
        s["start"]
        for s in _delivery_slots(client, shop)[1:]
        if s.get("zone_name") == SHARON
    )

    res = _order(client, shop, sent, start, "נתניה")
    assert res.status_code in (200, 201), res.text
    order = _stored(db, shop)
    assert (order.place_label, order.delivery_zone_name) == (SHARON, SHARON)
