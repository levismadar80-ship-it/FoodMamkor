"""«מקבלים הזמנות עד» closes the order form too (Refs MEH-4467).

A pickup point or a delivery zone may say «מזמינים עד יום רביעי 15:00». The
business page showed it and the order form ignored it, so a customer could
order Thursday on Thursday morning.

Discrimination: each test checks a place with no cutoff next to one with it,
so an empty menu cannot pass for a closed place.
"""

import json
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

import pytest

from app.config import settings
from app.models.catalog import DeliveryArea, Product, ProducerLocation
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services import order_cutoffs, order_date_filter, order_delivery_days
from app.services.next_handover import row_cutoff
from app.services.product_order_menu import offered_slots
from app.services.product_order_slots import Slot
from app.utils.clock import ISRAEL_TZ
from tests.conftest import make_producer

THURSDAY = 4
# Wednesday 2/12/2026 in Israel; the handover is Thursday 3/12 at 16:00.
BEFORE = datetime(2026, 12, 2, 14, 59, tzinfo=ISRAEL_TZ).astimezone(UTC)
AFTER = datetime(2026, 12, 2, 15, 0, tzinfo=ISRAEL_TZ).astimezone(UTC)
THIS_WEEK, NEXT_WEEK = date(2026, 12, 3), date(2026, 12, 10)
CUTOFF = {"order_cutoff_day": "רביעי", "order_cutoff_time": "15:00"}


def _shop(db):
    producer = make_producer(db, name="משק בדיקת מועדים")
    row = ProducerOrderSettings(
        producer_id=producer.id,
        enabled=True,
        business_id_number="512345678",
        slot_minutes=60,
        lead_time_hours=0,
    )
    db.add_all([row, Product(producer_id=producer.id, name="חלה", price_min=20)])
    db.commit()
    return producer, row


def _window(db, producer, fulfilment, **place):
    db.add(
        ProducerOrderWindow(
            producer_id=producer.id,
            weekday=THURSDAY,
            start_time=time(16),
            end_time=time(17),
            fulfilment=fulfilment,
            **place,
        )
    )
    db.commit()


def _point(db, producer, label, **fields):
    row = ProducerLocation(
        producer_id=producer.id, kind="pickup", label=label, city="חדרה", **fields
    )
    db.add(row)
    db.commit()
    return row


def _days(slots, **place):
    return [
        s.start.astimezone(ISRAEL_TZ).date()
        for s in slots
        if all(getattr(s, k) == v for k, v in place.items())
    ]


def test_a_point_closes_at_its_own_cutoff_and_the_other_point_does_not(db):
    producer, row = _shop(db)
    closes = _point(db, producer, "צפון", **CUTOFF)
    open_point = _point(db, producer, "דרום")
    _window(db, producer, "pickup")  # one week for both points

    before = offered_slots(db, producer, row, BEFORE)
    after = offered_slots(db, producer, row, AFTER)

    assert _days(before, location_id=closes.id)[0] == THIS_WEEK
    assert _days(after, location_id=closes.id)[0] == NEXT_WEEK
    assert _days(after, location_id=open_point.id)[0] == THIS_WEEK


def test_the_business_itself_may_still_propose_the_closed_day(db):
    producer, row = _shop(db)
    point = _point(db, producer, "צפון", **CUTOFF)
    _window(db, producer, "pickup")
    offered = offered_slots(db, producer, row, AFTER, as_business=True)
    assert _days(offered, location_id=point.id)[0] == THIS_WEEK


def test_a_zone_with_its_own_hours_closes_at_its_cutoff(db):
    producer, row = _shop(db)
    producer.offers_delivery, producer.delivery_fee = True, 20
    producer.delivery_zones = [
        {"name": "השרון", "delivery_days": [], **CUTOFF},
        {"name": "הצפון", "delivery_days": []},
    ]
    for city, zone in (("נתניה", "השרון"), ("חיפה", "הצפון")):
        db.add(DeliveryArea(producer_id=producer.id, city=city, zone_name=zone))
        _window(db, producer, "delivery", zone_name=zone)

    assert _days(offered_slots(db, producer, row, BEFORE), zone_name="השרון")[0] == (
        THIS_WEEK
    )
    after = offered_slots(db, producer, row, AFTER)
    assert _days(after, zone_name="השרון")[0] == NEXT_WEEK
    assert _days(after, zone_name="הצפון")[0] == THIS_WEEK


def test_at_shared_hours_the_citys_zone_cutoff_still_counts(db):
    producer, _row = _shop(db)
    db.add(
        DeliveryArea(producer_id=producer.id, city="נתניה", zone_name="השרון", **CUTOFF)
    )
    db.add(DeliveryArea(producer_id=producer.id, city="חיפה"))
    db.commit()
    start = datetime(2026, 12, 3, 16, tzinfo=ISRAEL_TZ).astimezone(UTC)
    shared = Slot(
        start=start,
        end=start,
        fulfilment="delivery",
        alcohol_ok=True,
        location_id=None,
        zone_name=None,
    )

    def reach(city, now):
        rule = order_delivery_days.city_days(db, producer.id, city)
        return order_delivery_days.for_city([shared], rule, now)

    assert reach("נתניה", BEFORE) == [shared]
    assert reach("נתניה", AFTER) == []
    assert reach("חיפה", AFTER) == [shared]


@pytest.mark.parametrize(("now", "found"), [(BEFORE, True), (AFTER, False)])
def test_the_date_filter_agrees_with_the_order_form(db, monkeypatch, now, found):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    monkeypatch.setattr(order_date_filter, "utc_now", lambda: now)
    monkeypatch.setattr(order_date_filter, "israel_today", lambda: date(2026, 12, 2))
    producer, _row = _shop(db)
    _point(db, producer, "צפון", **CUTOFF)
    _window(db, producer, "pickup")
    assert (producer.id in order_date_filter.producer_ids_open_on(db, THIS_WEEK)) is (
        found
    )


def test_a_half_stated_cutoff_closes_nothing(db):
    producer, _row = _shop(db)
    producer.delivery_zones = [{"name": "השרון", "order_cutoff_day": "רביעי"}]
    db.commit()
    assert order_cutoffs.place_cutoffs(db, [producer])[producer.id] == {}


# The same cases the order form is tested with (OrderRulesShared.test.jsx).
SHARED = json.loads(
    (Path(__file__).parent / "fixtures" / "order_cutoff_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]


@pytest.mark.parametrize("case", SHARED, ids=[c["name"] for c in SHARED])
def test_the_server_closes_when_the_order_form_does(case):
    start = datetime.fromisoformat(case["start"])
    slot = Slot(
        start=start.replace(tzinfo=None),
        end=start.replace(tzinfo=None) + timedelta(hours=1),
        fulfilment="pickup",
        alcohol_ok=True,
    )
    cutoff = row_cutoff(*case["cutoff"]) if case["cutoff"] else None
    now = datetime.fromisoformat(case["now"])
    assert order_cutoffs.cutoff_passed(slot, cutoff, now) is case["passed"]
