"""MEH-4074 — «למתי?»: GET /producers?order_date=YYYY-MM-DD.

Keeps the businesses a buyer can really order from for that Israel date: they
take orders on the site and the slot engine (product_order_slots) offers them at
least one slot that day — after lead time, Shabbat, a closed day (and vacation, the same ClosedDays) and
a full per-slot cap. One case per rule, each against a business that WOULD be
open without it, so a missing rule turns its case red.

The clock is frozen: `utc_now` and `israel_today` in the module under test.
Discrimination: drop the cap step in order_date_filter → the full-slot case goes
red; drop `closed_days` → the closed-day case; pass `lead_time_hours=0` → the
lead case; drop the date bound in the router → the 422 cases.
"""

import uuid
from datetime import date, datetime, time, timedelta

import pytest

from app.config import settings
from app.models.catalog import Product
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
)
from app.services import order_date_filter
from tests.conftest import make_producer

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


def test_today_and_the_60th_day_are_accepted(client, db):
    for day in (TODAY, TODAY + timedelta(days=60)):
        res = client.get("/producers", params={"order_date": day.isoformat()})
        assert res.status_code == 200, res.text
