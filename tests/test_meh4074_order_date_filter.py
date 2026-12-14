"""MEH-4074 — «למתי?»: GET /producers?order_date=YYYY-MM-DD.

Keeps the businesses a buyer can really order from for that Israel date: they
take orders on the site and the slot engine (product_order_slots) offers them at
least one slot that day — after lead time, Shabbat, a closed day (and vacation, the same ClosedDays) and
a full per-slot cap. One case per rule, each against a business that WOULD be
open without it, so a missing rule turns its case red.

The clock is frozen: `utc_now` and `israel_today` in the module under test.
Discrimination: drop the cap step in order_date_filter → the full-slot case goes
red; drop `closed_days` → the closed-day case; pass `lead_time_hours=0` → the
lead case; drop the date bound in the router → the 422 cases; the unpriced
delivery drop, the horizon and the batched price query each have their own case,
and the parity case holds the filter equal to `offered_slots` day by day.
"""

import uuid
from datetime import date, datetime, time, timedelta

import pytest

from app.config import settings
from app.models.catalog import DeliveryArea, Product
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
)
from app.services import order_date_filter
from tests.conftest import add_main_address, make_producer

# Tuesday 1/12/2026, 10:00 in Israel (UTC+2). Wednesday 2/12 is weekday 3,
# Friday 4/12 is weekday 5, Saturday 5/12 is weekday 6.
NOW_UTC = datetime(2026, 12, 1, 8, 0)
TODAY = date(2026, 12, 1)
WED, FRI, SAT = 3, 5, 6
WEDNESDAY = "2026-12-02"


@pytest.fixture(autouse=True)
def frozen(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    monkeypatch.setattr(order_date_filter, "utc_now", lambda: NOW_UTC)
    monkeypatch.setattr(order_date_filter, "israel_today", lambda: TODAY)


def _business(db, weekday=WED, fulfilment="pickup", **order_settings):
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}")
    order_settings.setdefault("lead_time_hours", 2)
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id,
            enabled=True,
            business_id_number="512345678",
            slot_minutes=60,
            **order_settings,
        )
    )
    db.add(
        ProducerOrderWindow(
            producer_id=producer.id,
            weekday=weekday,
            start_time=time(10, 0),
            end_time=time(12, 0),
            fulfilment=fulfilment,
        )
    )
    db.add(Product(producer_id=producer.id, name="חלה", price_min=20))
    add_main_address(db, producer, commit=False)  # MEH-4561: where to pick up
    db.commit()
    return producer


def _ids(client, day, **params):
    res = client.get("/producers", params={"order_date": day, **params})
    assert res.status_code == 200, res.text
    return {row["id"] for row in res.json()}


def test_zero_one_and_many_businesses_open_on_the_date(client, db):
    assert _ids(client, WEDNESDAY) == set()  # 0
    first = _business(db)
    _business(db, weekday=FRI)  # open, but on another day
    assert _ids(client, WEDNESDAY) == {str(first.id)}  # 1
    second = _business(db)
    assert _ids(client, WEDNESDAY) == {str(first.id), str(second.id)}  # many


def test_a_business_not_taking_site_orders_is_left_out(client, db):
    business = _business(db)
    db.query(ProducerOrderSettings).filter_by(producer_id=business.id).update(
        {"enabled": False}
    )
    db.commit()
    assert _ids(client, WEDNESDAY) == set()


def test_lead_time_hides_today_but_not_a_later_day(client, db):
    business = _business(db, weekday=2, lead_time_hours=48)  # Tuesday window
    assert _ids(client, TODAY.isoformat()) == set()
    assert _ids(client, "2026-12-08") == {str(business.id)}  # next Tuesday


def test_a_full_slot_cap_hides_the_day(client, db):
    business = _business(db, auto_confirm_slot_cap=1)
    for hour in (8, 9):  # 10:00 and 11:00 Israel = 08:00 and 09:00 UTC
        start = datetime(2026, 12, 2, hour, 0)
        db.add(
            ProductOrder(
                producer_id=business.id,
                customer_name="דנה לוי",
                customer_phone="+972501234567",
                fulfilment="pickup",
                slot_start=start,
                slot_end=start + timedelta(hours=1),
                estimated_total_agorot=5000,
                status="pending",
            )
        )
    db.commit()
    assert _ids(client, WEDNESDAY) == set()


def test_shabbat_hides_an_observant_business_only(client, db):
    observant = _business(db, weekday=SAT, shabbat_observant=True)
    other = _business(db, weekday=SAT)
    assert _ids(client, "2026-12-05") == {str(other.id)}
    assert str(observant.id) not in _ids(client, "2026-12-05")


def test_a_day_the_owner_closed_hides_the_business(client, db):
    business = _business(db)
    open_too = _business(db)
    business.special_hours = {WEDNESDAY: {"ranges": []}}
    db.commit()
    assert _ids(client, WEDNESDAY) == {str(open_too.id)}


def test_the_delivery_axis_needs_a_delivery_slot(db):
    pickup = _business(db)
    both = _business(db, fulfilment="delivery")
    both.offers_delivery = True
    both.delivery_fee = 20
    both.delivery_nationwide = True
    db.commit()
    day = date(2026, 12, 2)
    assert order_date_filter.producer_ids_open_on(db, day, "delivery") == {both.id}
    assert order_date_filter.producer_ids_open_on(db, day, "pickup") == {pickup.id}
    assert order_date_filter.producer_ids_open_on(db, day) == {pickup.id, both.id}


@pytest.mark.parametrize("day", ["2026-11-30", "2027-01-31"])
def test_a_past_date_or_one_past_60_days_is_refused(client, db, day):
    res = client.get("/producers", params={"order_date": day})
    assert res.status_code == 422
    assert "תאריך" in res.json()["detail"]


def test_today_and_the_last_day_with_a_slot_are_accepted(client, db):
    # compute_slots offers offsets 0..59, so day 59 is the last one (review).
    for day in (TODAY, TODAY + timedelta(days=59)):
        res = client.get("/producers", params={"order_date": day.isoformat()})
        assert res.status_code == 200, res.text
    res = client.get(
        "/producers", params={"order_date": (TODAY + timedelta(days=60)).isoformat()}
    )
    assert res.status_code == 422


def test_a_delivery_no_city_can_be_priced_for_is_not_offered(db):
    unpriced = _business(db, fulfilment="delivery")
    unpriced.offers_delivery = True  # no fee on the business or on any city
    priced = _business(db, fulfilment="delivery")
    priced.offers_delivery, priced.delivery_fee, priced.delivery_nationwide = (
        True,
        20,
        True,
    )
    db.commit()
    assert order_date_filter.producer_ids_open_on(db, date(2026, 12, 2)) == {priced.id}


def test_a_vacation_hides_the_business_until_its_return(db):
    away = _business(db)
    away.availability_state, away.vacation_until = "on_vacation", date(2026, 12, 3)
    db.commit()
    assert order_date_filter.producer_ids_open_on(db, date(2026, 12, 2)) == set()
    assert order_date_filter.producer_ids_open_on(db, date(2026, 12, 9)) == {away.id}


def test_a_long_product_lead_opens_days_past_two_weeks(db):
    short = _business(db)
    long_lead = _business(db)
    db.query(Product).filter_by(producer_id=long_lead.id).update({"lead_days": 30})
    db.commit()
    day = date(2026, 12, 23)  # a Wednesday 22 days ahead
    assert order_date_filter.producer_ids_open_on(db, day) == {long_lead.id}
    assert short.id not in order_date_filter.producer_ids_open_on(db, day)


def test_the_route_reads_the_fulfilment_from_the_other_filters(client, db):
    pickup = _business(db)
    deliver = _business(db, fulfilment="delivery")
    deliver.offers_delivery, deliver.delivery_fee, deliver.delivery_nationwide = (
        True,
        20,
        True,
    )
    db.commit()
    assert _ids(client, WEDNESDAY, has_delivery="true") == {str(deliver.id)}
    assert _ids(client, WEDNESDAY) == {str(pickup.id), str(deliver.id)}


def _shapes(db):
    plain = _business(db)
    observant = _business(db, weekday=SAT, shabbat_observant=True)
    leady = _business(db, weekday=2, lead_time_hours=48)
    closed = _business(db)
    closed.special_hours = {WEDNESDAY: {"ranges": []}}
    unpriced = _business(db, fulfilment="delivery")
    unpriced.offers_delivery = True
    db.commit()
    return [plain, observant, leady, closed, unpriced]


def test_the_filter_agrees_with_the_order_menu_on_every_day(db):
    """The two answers together: a business is kept for a day exactly when its
    own order menu (product_order_menu.offered_slots) has a slot that day."""
    from app.services.product_order_menu import offered_slots

    shapes = _shapes(db)
    for offset in range(14):
        day = TODAY + timedelta(days=offset)
        kept = order_date_filter.producer_ids_open_on(db, day)
        for producer in shapes:
            row = (
                db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).one()
            )
            menu = offered_slots(db, producer, row, NOW_UTC)
            has_slot = any(order_date_filter._slot_day(slot) == day for slot in menu)
            assert (producer.id in kept) == has_slot, (producer.name, day)


def test_the_query_count_does_not_grow_with_the_businesses(db):
    from sqlalchemy import event

    def count(n_extra):
        for _ in range(n_extra):
            deliver = _business(db, fulfilment="delivery")
            deliver.offers_delivery, deliver.delivery_fee = True, 20
            deliver.delivery_nationwide = True
        db.commit()
        statements = []
        listener = lambda *args: statements.append(1)  # noqa: E731
        event.listen(db.get_bind(), "before_cursor_execute", listener)
        try:
            order_date_filter.producer_ids_open_on(db, date(2026, 12, 2))
        finally:
            event.remove(db.get_bind(), "before_cursor_execute", listener)
        return len(statements)

    assert count(1) == count(5)


def test_date_and_city_require_the_same_delivery_zone(client, db):
    business = _business(db, fulfilment="delivery")
    business.offers_delivery, business.delivery_fee = True, 20
    business.delivery_zones = [{"name": "צפון"}, {"name": "חוף"}]
    db.query(ProducerOrderWindow).filter_by(producer_id=business.id).update(
        {"zone_name": "צפון"}
    )
    db.add_all(
        [
            DeliveryArea(producer_id=business.id, city="חיפה", zone_name="צפון"),
            DeliveryArea(producer_id=business.id, city="זכרון יעקב", zone_name="חוף"),
        ]
    )
    db.commit()
    assert _ids(client, WEDNESDAY, delivery_city="חיפה") == {str(business.id)}
    assert _ids(client, WEDNESDAY, delivery_city="זכרון יעקב") == set()
    assert _ids(client, WEDNESDAY, has_delivery="true") == {str(business.id)}


def test_date_and_city_require_shared_window_to_fit_weekday_and_price(client, db):
    business = _business(db, fulfilment="delivery")
    business.offers_delivery = True
    db.add_all(
        [
            DeliveryArea(
                producer_id=business.id,
                city="חיפה",
                delivery_day="רביעי",
                delivery_fee=0,
            ),
            DeliveryArea(
                producer_id=business.id,
                city="זכרון יעקב",
                delivery_day="חמישי",
                delivery_fee=15,
            ),
            DeliveryArea(producer_id=business.id, city="ירושלים", delivery_day="רביעי"),
        ]
    )
    db.commit()
    assert _ids(client, WEDNESDAY, delivery_city="חיפה") == {str(business.id)}
    assert _ids(client, WEDNESDAY, delivery_city="זכרון יעקב") == set()
    assert _ids(client, WEDNESDAY, delivery_city="ירושלים") == set()
