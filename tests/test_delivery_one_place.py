"""Refs MEH-4467 (Sapir 25/12): delivery is said once.

* A zone with order hours of its own delivers on the days of those hours, on
  the page too (services/delivery_zones.py follow_order_hours).
* The parcel by post costs what nationwide delivery costs on the page, and
  follows it, unless the two were given different prices
  (services/product_order_shipping.py price_follows_page).
"""

import uuid

import pytest

from app.config import settings
from app.models.models import DeliveryArea
from app.models.product_orders import ProducerOrderSettings
from tests.conftest import auth_header, make_producer, make_user

SHARON = "השרון"
GALIL = "הגליל"


@pytest.fixture(autouse=True)
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


@pytest.fixture
def owner(db):
    producer = make_producer(
        db, name=f"משק {uuid.uuid4().hex[:6]}", by_arrangement=True
    )
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _settings(db, producer, **over):
    row = ProducerOrderSettings(
        producer_id=producer.id,
        **{"enabled": True, "business_id_number": "512345678", **over},
    )
    db.add(row)
    db.commit()
    return row


def _page(client, user, **body):
    res = client.put("/producers/me", json=body, headers=auth_header(user))
    assert res.status_code == 200, res.text
    return res.json()


def _zones(client, user, sharon=("שלישי",)):
    return _page(
        client,
        user,
        offers_delivery=True,
        delivery_nationwide=False,
        delivery_zones=[
            {"name": SHARON, "cities": ["נתניה"], "delivery_days": list(sharon)},
            {"name": GALIL, "cities": ["עכו"], "delivery_days": ["רביעי"]},
        ],
    )


def _hours(client, user, *rows):
    res = client.put(
        "/producers/me/order-windows",
        json={
            "windows": [
                {
                    "weekday": day,
                    "start_time": "10:00",
                    "end_time": "12:00",
                    "fulfilment": "delivery",
                    "location_id": None,
                    "zone_name": zone,
                }
                for day, zone in rows
            ]
        },
        headers=auth_header(user),
    )
    assert res.status_code == 200, res.text


def _days(db, producer):
    db.expire_all()
    zones = {z["name"]: z["delivery_days"] for z in producer.delivery_zones}
    cities = {
        a.city: a.delivery_days
        for a in db.query(DeliveryArea).filter(DeliveryArea.producer_id == producer.id)
    }
    return zones, cities


def test_a_zones_own_hours_set_its_days_on_the_page(client, db, owner):
    user, producer = owner
    _settings(db, producer)
    _zones(client, user)
    _hours(client, user, (1, None), (4, SHARON), (0, SHARON))
    zones, cities = _days(db, producer)
    assert zones == {SHARON: ["ראשון", "חמישי"], GALIL: ["רביעי"]}
    assert cities == {"נתניה": ["ראשון", "חמישי"], "עכו": ["רביעי"]}


def test_a_page_save_cannot_put_the_zone_on_another_day(client, db, owner):
    user, producer = owner
    _settings(db, producer)
    _zones(client, user)
    _hours(client, user, (4, SHARON))
    _zones(client, user, sharon=("שני",))
    zones, cities = _days(db, producer)
    assert zones[SHARON] == ["חמישי"]
    assert cities["נתניה"] == ["חמישי"]


def test_with_ordering_off_the_page_keeps_the_days_written_on_it(client, db, owner):
    user, producer = owner
    _settings(db, producer)
    _zones(client, user)
    _hours(client, user, (4, SHARON))
    db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).update(
        {"enabled": False}
    )
    db.commit()
    _zones(client, user, sharon=("שני",))
    assert _days(db, producer)[0][SHARON] == ["שני"]


def _parcel(db, producer):
    db.expire_all()
    row = db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).one()
    return row.shipping_fee_agorot, row.shipping_free_above_agorot


NATIONWIDE = {"offers_delivery": True, "delivery_nationwide": True}


@pytest.mark.parametrize(
    ("parcel", "change", "after"),
    [
        # Same price: the parcel follows, the fee and the free amount.
        ((3500, 25000), {"delivery_fee": 40}, (4000, 25000)),
        ((3500, 25000), {"free_delivery_above": 300}, (3500, 30000)),
        ((3500, 25000), {"delivery_fee": 0}, (0, 25000)),
        # A price of its own stays.
        ((5000, 25000), {"delivery_fee": 40}, (5000, 25000)),
        ((3500, None), {"delivery_fee": 40}, (3500, None)),
        # A cleared page price would leave a parcel with none.
        ((3500, 25000), {"delivery_fee": None}, (3500, 25000)),
        # A save about something else.
        ((3500, 25000), {"delivery_min_order": 100}, (3500, 25000)),
        # No longer nationwide: the page's price is the local one now.
        (
            (3500, 25000),
            {"delivery_nationwide": False, "delivery_fee": 20},
            (3500, 25000),
        ),
    ],
)
def test_the_parcels_price_follows_the_page(client, db, owner, parcel, change, after):
    user, producer = owner
    _page(client, user, **NATIONWIDE, delivery_fee=35, free_delivery_above=250)
    _settings(
        db,
        producer,
        shipping_enabled=True,
        shipping_fee_agorot=parcel[0],
        shipping_free_above_agorot=parcel[1],
    )
    _page(client, user, **change)
    assert _parcel(db, producer) == after


def test_nationwide_ticked_now_does_not_touch_a_parcel(client, db, owner):
    user, producer = owner
    _page(
        client, user, offers_delivery=True, delivery_nationwide=False, delivery_fee=35
    )
    _settings(db, producer, shipping_enabled=True, shipping_fee_agorot=3500)
    _page(client, user, **NATIONWIDE, delivery_fee=50)
    assert _parcel(db, producer) == (3500, None)


def test_with_ordering_off_the_hours_leave_the_page_alone(client, db, owner):
    user, producer = owner
    _settings(db, producer, enabled=False)
    _zones(client, user)
    _hours(client, user, (4, SHARON))
    assert _days(db, producer)[0][SHARON] == ["שלישי"]


def test_switching_ordering_on_brings_the_hours_days_to_the_page(client, db, owner):
    user, producer = owner
    _settings(db, producer, enabled=False)
    _zones(client, user)
    _hours(client, user, (4, SHARON))
    body = {
        "enabled": True,
        "auto_confirm": False,
        "auto_confirm_slot_cap": None,
        "cancel_cutoff_hours": 24,
        "shabbat_observant": False,
        "min_order_agorot": None,
        "slot_minutes": 60,
        "lead_time_hours": 24,
        "business_id_number": "512345678",
    }
    res = client.put(
        "/producers/me/order-settings", json=body, headers=auth_header(user)
    )
    assert res.status_code == 200, res.text
    zones, cities = _days(db, producer)
    assert zones[SHARON] == ["חמישי"]
    assert cities["נתניה"] == ["חמישי"]


def test_the_admin_switching_it_on_does_the_same(client, db, owner):
    user, producer = owner
    _settings(db, producer, enabled=False)
    _zones(client, user)
    _hours(client, user, (4, SHARON))
    admin = make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")
    res = client.put(
        f"/admin/producers/{producer.id}/orders-on-behalf",
        json={"enabled": True, "owner_consent": True},
        headers=auth_header(admin),
    )
    assert res.status_code == 200, res.text
    assert _days(db, producer)[0][SHARON] == ["חמישי"]
