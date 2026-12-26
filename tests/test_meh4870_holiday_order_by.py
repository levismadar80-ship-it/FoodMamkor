"""MEH-4870: «הזמנה עד» on the holiday pages (GET /producers/holiday-order-by).

The holiday is a Saturday (Tu BiShvat, 23/1/2027), so the last hand-over is a
Friday, or earlier. The clock is passed in, never read.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta

import pytest
from app.config import settings
from app.models.catalog import DeliveryArea, ProducerLocation, Product
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services.holiday_order_by import SHOW_DAYS_BEFORE, holiday_order_by

from tests.conftest import add_main_address, make_producer

HOLIDAY = date(2027, 1, 23)  # Saturday
NOW = datetime(2027, 1, 18, 8, 0, tzinfo=UTC)  # Monday 10:00 in Israel
THURSDAY_NOON = datetime(2027, 1, 21, 10, 0, tzinfo=UTC)
SUN, TUE, FRI, SAT = 0, 2, 5, 6


@pytest.fixture(autouse=True)
def orders_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _area(db, producer, day="שישי", cutoff=("חמישי", "12:00")):
    db.add(
        DeliveryArea(
            producer_id=producer.id,
            city=f"עיר {uuid.uuid4().hex[:4]}",
            delivery_days=[day],
            order_cutoff_day=cutoff[0] if cutoff else None,
            order_cutoff_time=cutoff[1] if cutoff else None,
        )
    )
    db.commit()


def _site_business(db, weekday=FRI, **order_settings):
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}")
    order_settings.setdefault("lead_time_hours", 24)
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
            fulfilment="pickup",
        )
    )
    db.add(Product(producer_id=producer.id, name="חלה", price_min=20))
    add_main_address(db, producer, commit=False)
    db.commit()
    return producer


def _entry(db, producer, now=NOW, holiday=HOLIDAY):
    return holiday_order_by(db, [producer.id], holiday, now).get(str(producer.id))


def test_a_stated_cutoff_before_a_saturday_holiday(db):
    producer = make_producer(db)
    _area(db, producer)
    assert _entry(db, producer) == {"open_until": THURSDAY_NOON}


def test_no_stated_time_and_no_site_orders_gives_no_line(db):
    producer = make_producer(db)
    _area(db, producer, cutoff=None)
    assert _entry(db, producer) is None


def test_no_days_at_all_gives_no_line(db):
    assert _entry(db, make_producer(db)) is None


def test_closed_once_the_moment_passes(db):
    producer = make_producer(db)
    _area(db, producer)
    assert _entry(db, producer, THURSDAY_NOON - timedelta(minutes=1))["open_until"]
    assert _entry(db, producer, THURSDAY_NOON) == {"open_until": None}


def test_a_last_hand_over_earlier_this_week_reads_as_closed(db):
    producer = make_producer(db)
    _area(db, producer, day="ראשון", cutoff=("שבת", "20:00"))  # last was 17/1
    assert _entry(db, producer) == {"open_until": None}


def test_a_hand_over_on_the_holiday_itself_does_not_count(db):
    producer = make_producer(db)
    _area(db, producer, day="שבת")
    # The Saturday before, 16/1: closed on Thursday 14/1.
    assert _entry(db, producer) == {"open_until": None}


def test_several_areas_take_the_earliest_still_open(db):
    producer = make_producer(db)
    _area(db, producer, day="רביעי", cutoff=("ראשון", "12:00"))  # passed
    _area(db, producer, day="שישי", cutoff=("רביעי", "18:00"))
    _area(db, producer, day="שישי")
    assert _entry(db, producer) == {
        "open_until": datetime(2027, 1, 20, 16, 0, tzinfo=UTC)
    }


def test_a_pickup_point_with_its_own_days(db):
    producer = make_producer(db)
    db.add(
        ProducerLocation(
            producer_id=producer.id,
            kind="pickup",
            label="נקודה",
            pickup_days=["שישי"],
            order_cutoff_day="חמישי",
            order_cutoff_time="12:00",
        )
    )
    db.commit()
    assert _entry(db, producer) == {"open_until": THURSDAY_NOON}


def test_a_date_the_owner_closed_moves_to_the_one_before(db):
    producer = make_producer(db)
    _area(db, producer)
    producer.special_hours = {"2027-01-22": {"ranges": []}}
    db.commit()
    assert _entry(db, producer) == {"open_until": None}  # 15/1, closed 14/1


def test_a_vacation_over_the_holiday_gives_no_line(db):
    producer = make_producer(db)
    _area(db, producer)
    producer.availability_state = "on_vacation"
    producer.vacation_until = HOLIDAY
    db.commit()
    assert _entry(db, producer) is None


def test_site_orders_count_the_notice_from_the_last_slot(db):
    producer = _site_business(db, lead_time_hours=24)
    # Last slot Friday 11:00 Israel = 09:00 UTC, one day earlier.
    assert _entry(db, producer) == {
        "open_until": datetime(2027, 1, 21, 9, 0, tzinfo=UTC)
    }


def test_site_orders_with_an_earlier_stated_cutoff(db):
    producer = _site_business(db, lead_time_hours=2)
    db.query(ProducerLocation).filter_by(producer_id=producer.id).update(
        {
            "kind": "pickup",
            "order_cutoff_day": "חמישי",
            "order_cutoff_time": "12:00",
        }
    )
    db.commit()
    assert _entry(db, producer) == {"open_until": THURSDAY_NOON}


def test_a_business_that_is_not_listed_is_left_out(db):
    producer = make_producer(db)
    _area(db, producer)
    producer.status = "pending"
    db.commit()
    assert _entry(db, producer) is None


def test_only_in_the_weeks_before_the_holiday(db):
    producer = make_producer(db)
    _area(db, producer)
    midday = datetime(2027, 1, 23, 10, 0, tzinfo=UTC)
    assert _entry(db, producer, midday) is None  # the holiday began
    first = midday - timedelta(days=SHOW_DAYS_BEFORE)
    assert _entry(db, producer, first)
    assert _entry(db, producer, first - timedelta(days=1)) is None


def test_the_route_answers_zero_one_and_many(client, db, monkeypatch):
    soon = datetime.now(UTC).date() + timedelta(days=15)
    url = "/producers/holiday-order-by"
    first, second, bare = (make_producer(db, name=f"עסק {n}") for n in "אבג")

    def ask(*rows):
        res = client.get(
            url, params={"holiday": soon.isoformat(), "id": [str(r.id) for r in rows]}
        )
        assert res.status_code == 200, res.text
        return res.json()

    for producer in (first, second):
        for day in ("שני", "חמישי"):
            _area(db, producer, day=day, cutoff=("ראשון", "09:00"))
    assert ask(bare) == {}
    assert set(ask(first, bare)) == {str(first.id)}
    many = ask(first, second, bare)
    assert set(many) == {str(first.id), str(second.id)}
    assert set(many[str(first.id)]) == {"open_until"}


def test_the_route_limits_how_many_ids(client):
    ids = [str(uuid.uuid4()) for _ in range(61)]
    res = client.get(
        "/producers/holiday-order-by", params={"holiday": "2027-01-23", "id": ids}
    )
    assert res.status_code == 422
