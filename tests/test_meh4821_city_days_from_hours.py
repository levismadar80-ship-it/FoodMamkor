"""MEH-4821 — a city with no delivery day of its own shows the days of the
shared delivery hours on the business page, the days its customers can order
for. A city with a day keeps it, a zone with hours of its own is not given the
shared days, and a business with no delivery hours is unchanged.
"""

from datetime import time

import pytest

from app.models.catalog import DeliveryArea
from app.models.product_orders import ProducerOrderWindow
from _test_meh3263_order_route__common import Shop, flag_on  # noqa: F401 — fixture

MON, THU = 1, 4


def _shop(db, weekdays, zone_hours=None, enabled=True):
    shop = Shop(db, enabled=enabled)
    db.query(ProducerOrderWindow).filter_by(
        producer_id=shop.producer.id, fulfilment="delivery"
    ).delete()
    db.query(DeliveryArea).filter_by(producer_id=shop.producer.id).delete()
    shop.producer.offers_delivery = True
    for weekday, zone in [(d, None) for d in weekdays] + [
        (d, z) for z, d in (zone_hours or {}).items()
    ]:
        db.add(
            ProducerOrderWindow(
                producer_id=shop.producer.id,
                weekday=weekday,
                start_time=time(8),
                end_time=time(12),
                fulfilment="delivery",
                zone_name=zone,
            )
        )
    for city, days, zone in [
        ("חיפה", None, None),
        ("עכו", ["חמישי"], None),
        ("נתניה", None, "השרון"),
    ]:
        db.add(
            DeliveryArea(
                producer_id=shop.producer.id,
                city=city,
                delivery_days=days,
                zone_name=zone,
            )
        )
    db.commit()
    return shop


def _days(client, shop):
    res = client.get(f"/producers/{shop.id}")
    assert res.status_code == 200, res.text
    return {a["city"]: a["delivery_days"] or [] for a in res.json()["delivery_areas"]}


@pytest.mark.usefixtures("flag_on")
def test_a_city_with_no_day_shows_every_delivery_day(client, db):
    days = _days(client, _shop(db, [THU, MON]))
    assert days["חיפה"] == ["שני", "חמישי"]
    assert days["עכו"] == ["חמישי"]
    assert days["נתניה"] == ["שני", "חמישי"]


@pytest.mark.usefixtures("flag_on")
def test_a_zone_with_its_own_hours_is_not_given_the_shared_days(client, db):
    days = _days(client, _shop(db, [MON], {"השרון": THU}))
    assert days["חיפה"] == ["שני"]
    assert days["נתניה"] == []


@pytest.mark.parametrize(("weekdays", "enabled"), [([], True), ([MON], False)])
@pytest.mark.usefixtures("flag_on")
def test_no_delivery_hours_or_orders_off_changes_nothing(client, db, weekdays, enabled):
    assert _days(client, _shop(db, weekdays, enabled=enabled))["חיפה"] == []
