"""MEH-4205 — the owner's order view names an order's place only when it tells
orders apart.

Since MEH-4187 a business with one pickup point gets that point on every
pickup order, so the owner's view (the order card, the day sheet) leaves the
label off when it is the business's single place of that kind. Two or more
places, or an order whose place is gone (its kept text differs from the one
left), keep the label. The buyer's view is not touched.
"""

import pytest

from app.models.catalog import ProducerLocation
from app.services import product_order_views as views
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
    stored_order,
)

pytestmark = pytest.mark.usefixtures("flag_on")


def _point(db, shop, label, address):
    row = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label=label,
        address=address,
        city="חדרה",
        lat=32.4,
        lng=34.9,
        location_precision="exact",
    )
    db.add(row)
    db.commit()
    return row


def _listed(client, shop):
    res = client.get("/producers/me/product-orders", headers=shop.headers)
    assert res.status_code == 200, res.text
    return [o["place_label"] for o in res.json()["orders"]]


def _zones(db, shop, *names):
    shop.producer.delivery_zones = [{"name": n, "cities": []} for n in names]
    db.commit()


NORTH = "צפון, הרצל 1, חדרה"
SOUTH = "דרום, הגפן 2, חדרה"


def test_two_points_name_the_orders_point(client, db):
    shop = Shop(db)
    _point(db, shop, "צפון", "הרצל 1")
    _point(db, shop, "דרום", "הגפן 2")
    stored_order(db, shop, place_label=SOUTH)
    assert _listed(client, shop) == [SOUTH]


def test_one_point_leaves_its_label_off(client, db):
    shop = Shop(db)
    _point(db, shop, "צפון", "הרצל 1")
    stored_order(db, shop, place_label=NORTH)
    assert _listed(client, shop) == [None]


def test_an_order_at_a_removed_point_keeps_its_label_beside_the_one_left(client, db):
    shop = Shop(db)
    _point(db, shop, "צפון", "הרצל 1")
    stored_order(db, shop, place_label=SOUTH)
    assert _listed(client, shop) == [SOUTH]


def test_one_zone_leaves_its_label_off_and_two_name_it(client, db):
    shop = Shop(db)
    stored_order(db, shop, fulfilment="delivery", place_label="צפון")
    _zones(db, shop, "צפון")
    assert _listed(client, shop) == [None]
    _zones(db, shop, "צפון", "דרום")
    assert _listed(client, shop) == ["צפון"]


def test_the_single_point_rule_is_per_kind(client, db):
    """One pickup point and one zone: neither is named, even together."""
    shop = Shop(db)
    _point(db, shop, "צפון", "הרצל 1")
    _zones(db, shop, "מרכז")
    stored_order(db, shop, place_label=NORTH)
    stored_order(db, shop, fulfilment="delivery", place_label="מרכז")
    assert _listed(client, shop) == [None, None]


def test_the_buyers_view_keeps_the_single_point(db):
    shop = Shop(db)
    _point(db, shop, "צפון", "הרצל 1")
    order = stored_order(db, shop, place_label=NORTH)
    assert views.buyer_view(db, order)["place_label"] == NORTH
    assert views.business_view(db, order)["place_label"] is None
