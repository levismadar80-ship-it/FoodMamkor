"""MEH-4786 — «איסוף עצמי» includes a business whose site orders are collected
at its main address.

Such a business has no pickup row (the order sheet sends the buyer to the main
address), so the row test alone missed every business that took orders on
23/12/2026. The filter (SQL) and the card / page flag (Python) are two forms of
one rule; the shape matrix below holds them together.
"""

from datetime import time

import pytest

from app.config import settings
from app.models.catalog import Product, ProducerLocation
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services.product_order_slots import TIME_MODE_DAY
from tests.conftest import auth_header, make_producer, make_user

PICKUP = {"pickup_points": "true"}


@pytest.fixture(autouse=True)
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _place(db, producer, kind="branch", city="רמת גן", **fields):
    row = ProducerLocation(
        producer_id=producer.id, kind=kind, city=city, lat=32.08, lng=34.81, **fields
    )
    db.add(row)
    db.flush()
    return row


def _taker(  # noqa: PLR0913 — one knob per shape
    db, name, *, windows=("pickup",), home="רמת גן", enabled=True, product=True, **row
):
    """A business with site orders: pickup hours, no pickup point."""
    producer = make_producer(db, name=name)
    producer.city = home
    if home:
        _place(db, producer, city=home, is_primary=True)
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id,
            enabled=enabled,
            business_id_number="512345678",
            **row,
        )
    )
    if "delivery" in windows:
        producer.offers_delivery = True
        producer.delivery_fee = 20
        producer.delivery_nationwide = True
    for fulfilment in windows:
        db.add(
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=0,
                start_time=time(10, 0),
                end_time=time(12, 0),
                fulfilment=fulfilment,
            )
        )
    if product:
        db.add(Product(producer_id=producer.id, name="לחם", price_min=20))
    db.commit()
    return producer


def _rows(res):
    assert res.status_code == 200, res.text
    return {row["name"]: row for row in res.json()}


COLLECTED = {"pickup hours", "both ways", "day mode"}


def _shapes(db):
    with_point = _taker(db, "has a pickup point")
    _place(db, with_point, kind="pickup", city="חיפה")
    # Day mode whose only pickup hours belong to a place that is no longer a
    # pickup point: the order menu offers no pickup, so neither does the filter.
    gone_point = _taker(
        db, "gone point", windows=("pickup", "delivery"), time_mode=TIME_MODE_DAY
    )
    branch = _place(db, gone_point, city="חיפה")
    db.query(ProducerOrderWindow).filter_by(
        producer_id=gone_point.id, fulfilment="pickup"
    ).update({"location_id": branch.id})
    db.commit()
    return {
        "pickup hours": _taker(db, "pickup hours"),
        "both ways": _taker(db, "both ways", windows=("pickup", "delivery")),
        "day mode": _taker(db, "day mode", windows=(), time_mode=TIME_MODE_DAY),
        "has a pickup point": with_point,
        "gone point": gone_point,
        "delivery only": _taker(db, "delivery only", windows=("delivery",)),
        "orders off": _taker(db, "orders off", enabled=False),
        "no product": _taker(db, "no product", product=False),
        "no address": _taker(
            db, "no address", home=None, windows=("pickup", "delivery")
        ),
    }


def test_filter_card_and_page_agree_for_every_shape(client, db):
    shapes = _shapes(db)
    filtered = set(_rows(client.get("/producers", params=PICKUP)))
    assert filtered == COLLECTED | {"has a pickup point"}
    listing = _rows(client.get("/producers"))
    assert set(listing) == set(shapes)
    for name, producer in shapes.items():
        page = client.get(f"/producers/{producer.id}").json()
        for row in (listing[name], page):
            assert row["offers_pickup"] is (name in filtered), name
            # The page's pickup block reads this one: a point, not an address.
            assert row["pickup_points"] is (name == "has a pickup point"), name


def test_pickup_together_with_site_orders_is_not_empty(client, db):
    """The pair that answered 0 on production."""
    _shapes(db)
    res = client.get("/producers", params={**PICKUP, "site_orders": "true"})
    assert set(_rows(res)) == COLLECTED | {"has a pickup point"}
    assert res.headers["X-Total-Count"] == "4"


def test_with_the_site_flag_off_orders_add_nothing(client, db, monkeypatch):
    shapes = _shapes(db)
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    assert set(_rows(client.get("/producers", params=PICKUP))) == {"has a pickup point"}
    page = client.get(f"/producers/{shapes['pickup hours'].id}").json()
    assert page["offers_pickup"] is False


@pytest.mark.parametrize(
    ("city", "expected"),
    [
        ("רמת גן", COLLECTED),
        # Orders are collected at the point, so the main address does not count.
        ("חיפה", {"has a pickup point"}),
        ("עכו", set()),
    ],
)
def test_a_city_keeps_only_who_hands_over_there(client, db, city, expected):
    _shapes(db)
    res = client.get("/producers", params={**PICKUP, "near_city": city})
    assert set(_rows(res)) == expected


def test_the_owner_reads_the_same_on_her_own_page(client, db):
    shapes = _shapes(db)
    for name, expected in (("pickup hours", True), ("delivery only", False)):
        owner = make_user(db, role="producer")
        owner.producer_id = shapes[name].id
        db.commit()
        res = client.get("/producers/me", headers=auth_header(owner))
        assert res.status_code == 200, res.text
        assert res.json()["offers_pickup"] is expected, name


def test_the_owner_page_opens_with_the_site_flag_off(client, db, monkeypatch):
    """With the flag off nothing sets takes_site_orders on the owner's row."""
    producer = _taker(db, "pickup hours")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    res = client.get("/producers/me", headers=auth_header(owner))
    assert res.status_code == 200, res.text
    assert res.json()["offers_pickup"] is False


def test_favorites_say_the_same(client, db):
    shapes = _shapes(db)
    user = make_user(db)
    headers = auth_header(user)
    for name in ("pickup hours", "delivery only"):
        res = client.post(f"/users/me/favorites/{shapes[name].id}", headers=headers)
        assert res.status_code == 201, res.text
    got = {
        f["producer"]["name"]: f["producer"]["offers_pickup"]
        for f in client.get("/users/me/favorites", headers=headers).json()
    }
    assert got == {"pickup hours": True, "delivery only": False}
