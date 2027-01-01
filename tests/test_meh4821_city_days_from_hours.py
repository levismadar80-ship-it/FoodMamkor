"""MEH-4821 — a city with no delivery day of its own shows the days of the
shared delivery hours on the business page, the days its customers can order
for. A city with a day keeps it, a zone with hours of its own is not given the
shared days, and a business with no delivery hours is unchanged. The day filter
and the owner's «which days» question read the same rule, and the page shows
the notice of the site orders when it stated none.
"""

from datetime import time

import pytest

from app.models.catalog import DeliveryArea
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services import chat_business_context
from app.services.customer_questions import missing_questions
from app.services.product_lead_days import site_order_page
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
                delivery_day=days[0] if days else None,  # both, as a save writes
                zone_name=zone,
            )
        )
    db.commit()
    return shop


def _days(client, shop):
    res = client.get(f"/producers/{shop.id}")
    assert res.status_code == 200, res.text
    areas = res.json()["delivery_areas"]
    # The page's rows read the first day, so it always goes with the list.
    for a in areas:
        assert a["delivery_day"] == (a["delivery_days"] or [None])[0], a
    return {a["city"]: a["delivery_days"] or [] for a in areas}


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


def _found(client, shop, **params):
    res = client.get("/producers", params=params)
    assert res.status_code == 200, res.text
    return str(shop.producer.id) in {row["id"] for row in res.json()}


@pytest.mark.usefixtures("flag_on")
def test_the_day_filter_finds_what_the_page_shows(client, db):
    shop = _shop(db, [MON], {"השרון": THU})
    assert _found(client, shop, delivery_day="שני")
    assert _found(client, shop, delivery_day="שני", delivery_city="חיפה")
    # Its own day, and a zone with hours of its own: not the shared Monday.
    assert not _found(client, shop, delivery_day="שני", delivery_city="עכו")
    assert not _found(client, shop, delivery_day="שני", delivery_city="נתניה")
    assert not _found(client, shop, delivery_day="רביעי")


@pytest.mark.usefixtures("flag_on")
def test_the_day_filter_ignores_hours_while_orders_are_off(client, db):
    shop = _shop(db, [MON], enabled=False)
    assert not _found(client, shop, delivery_day="שני")


@pytest.mark.parametrize(
    ("weekdays", "enabled", "asked"),
    [([MON], True, False), ([], True, True), ([MON], False, True)],
)
@pytest.mark.usefixtures("flag_on")
def test_the_owner_is_not_asked_for_days_the_page_shows(db, weekdays, enabled, asked):
    shop = _shop(db, weekdays, enabled=enabled)
    db.refresh(shop.producer)
    assert ("delivery_day" in missing_questions(shop.producer)) is asked


@pytest.mark.parametrize(
    ("stated", "hours", "enabled", "page"),
    [
        (None, 48, True, 2),
        (None, 36, True, 2),
        (None, 12, True, None),
        (None, 48, False, None),
        (14, 168, True, 14),
    ],
)
@pytest.mark.usefixtures("flag_on")
def test_the_page_shows_the_notice_of_site_orders(
    client, db, stated, hours, enabled, page
):
    shop = _shop(db, [MON], enabled=enabled)
    db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).update(
        {"lead_time_hours": hours}
    )
    shop.producer.order_lead_days = stated
    db.commit()
    res = client.get(f"/producers/{shop.id}")
    assert res.json()["order_lead_days"] == page
    db.refresh(shop.producer)
    assert shop.producer.order_lead_days == stated  # shown, not stored


@pytest.mark.parametrize(("stated", "days_ahead"), [(None, 2), (14, 14)])
@pytest.mark.usefixtures("flag_on")
def test_the_chat_says_what_the_page_shows(client, db, stated, days_ahead):
    shop = _shop(db, [MON], {"השרון": THU})
    db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).update(
        {"lead_time_hours": 48}
    )
    shop.producer.order_lead_days = stated
    db.commit()
    db.refresh(shop.producer)
    data = chat_business_context.facts(
        shop.producer,
        "",
        takes_site_orders=True,
        **site_order_page(db, shop.producer.id),
    )
    said = {a["city"]: a["days"] or [] for a in data["delivery"]["areas"]}
    assert said == _days(client, shop)
    [haifa] = [a for a in data["delivery"]["areas"] if a["city"] == "חיפה"]
    assert haifa["next_delivery"]["day"] == "שני"
    assert data["how_to_order"]["days_ahead_to_order"] == days_ahead
    # A business that takes no orders on the site: only what it wrote.
    bare = chat_business_context.facts(shop.producer, "")
    assert bare["how_to_order"]["days_ahead_to_order"] == stated
    assert {a["city"]: a["days"] for a in bare["delivery"]["areas"]}["חיפה"] is None
