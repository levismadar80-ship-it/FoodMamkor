"""MEH-4870: «הזמנה עד» on the holiday pages (GET /producers/holiday-order-by).

The holiday is a Saturday (Tu BiShvat, 23/1/2027), so the last hand-over is a
Friday, or earlier. The clock is passed in, never read.
"""

import uuid
from datetime import UTC, date, datetime, time, timedelta

import pytest
from sqlalchemy import event

from app.config import settings
from app.models.catalog import (
    DeliveryArea,
    ProducerLocation,
    Product,
    ProductVariant,
)
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
)
from app.services.holiday_order_by import SHOW_DAYS_BEFORE, holiday_order_by
from app.services.product_order_clock import rest_end_if_inside
from app.utils.clock import ISRAEL_TZ

from app.utils.clock import israel_today
from tests.conftest import add_main_address, make_producer

HOLIDAY = date(2027, 1, 23)  # Saturday
NOW = datetime(2027, 1, 18, 8, 0, tzinfo=UTC)  # Monday 10:00 in Israel
THURSDAY_NOON = datetime(2027, 1, 21, 10, 0, tzinfo=UTC)
SUN, TUE, FRI, SAT = 0, 2, 5, 6


@pytest.fixture(autouse=True)
def orders_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _area(db, producer, day="שישי", cutoff=("חמישי", "12:00")):
    producer.offers_delivery = True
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


def test_an_observant_business_closes_when_shabbat_begins(db):
    """Refs MEH-4069: Sunday's notice of a day lands on Shabbat, when the order
    route refuses, so the last moment to order is Friday before it."""
    holiday = date(2027, 1, 19)  # Tuesday
    now = datetime(2027, 1, 12, 8, 0, tzinfo=UTC)
    plain = _site_business(db, weekday=SUN, lead_time_hours=24)
    observant = _site_business(
        db, weekday=SUN, lead_time_hours=24, shabbat_observant=True
    )
    # Last slot Sunday 17/1 11:00 Israel; a day before it is Shabbat 11:00.
    assert _entry(db, plain, now, holiday)["open_until"] == datetime(
        2027, 1, 16, 9, 0, tzinfo=UTC
    )
    until = _entry(db, observant, now, holiday)["open_until"]
    assert until.astimezone(ISRAEL_TZ).date() == date(2027, 1, 15)
    assert not rest_end_if_inside(until - timedelta(seconds=1))
    assert rest_end_if_inside(until)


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


def _site_delivery(db, weekday=FRI):
    """Takes delivery orders on the site, at hours shared by every city."""
    producer = _site_business(db, weekday=weekday, lead_time_hours=2)
    db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).update(
        {"fulfilment": "delivery"}
    )
    producer.delivery_fee = 20
    db.commit()
    return producer


def test_a_site_delivery_closes_with_the_city_and_not_with_the_slot(db):
    producer = _site_delivery(db)
    _area(db, producer, cutoff=("רביעי", "12:00"))
    assert _entry(db, producer) == {
        "open_until": datetime(2027, 1, 20, 10, 0, tzinfo=UTC)
    }


def test_a_site_delivery_on_a_day_no_city_gets_is_no_promise(db):
    producer = _site_delivery(db)
    _area(db, producer, day="רביעי", cutoff=None)
    assert _entry(db, producer) is None


def test_a_site_delivery_to_the_whole_country(db):
    producer = _site_delivery(db)
    producer.offers_delivery = producer.delivery_nationwide = True
    db.commit()
    # Friday 11:00 Israel = 09:00 UTC, two hours earlier.
    assert _entry(db, producer) == {
        "open_until": datetime(2027, 1, 22, 7, 0, tzinfo=UTC)
    }


def test_site_pickup_that_closed_leaves_a_delivery_ordered_by_phone(db):
    producer = _site_business(db, weekday=SUN)
    assert _entry(db, producer) == {"open_until": None}
    _area(db, producer)
    assert _entry(db, producer) == {"open_until": THURSDAY_NOON}


def test_a_business_that_ships_is_never_called_closed(db):
    producer = _site_business(
        db, weekday=SUN, shipping_enabled=True, shipping_fee_agorot=3000
    )
    assert _entry(db, producer) is None


def test_a_business_that_has_not_opened_gives_no_line(db):
    producer = make_producer(db)
    _area(db, producer)
    producer.opening_date = HOLIDAY + timedelta(days=30)
    db.commit()
    assert _entry(db, producer) is None


def test_areas_left_from_a_delivery_she_switched_off(db):
    producer = make_producer(db)
    _area(db, producer)
    producer.offers_delivery = False
    db.commit()
    assert _entry(db, producer) is None


def test_the_number_of_queries_does_not_grow_with_the_cards(db):
    ids = [_site_business(db).id for _ in range(6)]
    ids += [_site_delivery(db).id for _ in range(6)]
    counts = []

    def count(*_args):
        counts[-1] += 1

    engine = db.get_bind()
    event.listen(engine, "before_cursor_execute", count)
    try:
        for asked in (ids[:1] + ids[-1:], ids):
            db.expire_all()
            counts.append(0)
            holiday_order_by(db, asked, HOLIDAY, NOW)
    finally:
        event.remove(engine, "before_cursor_execute", count)
    assert counts[0] == counts[1]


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
    soon = israel_today() + timedelta(days=15)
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


# --- what the second review found: each of these promised too much or too little


def _point(db, producer, cutoff=None):
    db.add(
        ProducerLocation(
            producer_id=producer.id,
            kind="pickup",
            label="נקודה",
            order_cutoff_day=cutoff[0] if cutoff else None,
            order_cutoff_time=cutoff[1] if cutoff else None,
        )
    )
    db.commit()


def test_a_business_that_agrees_the_hour_keeps_its_points_closing_time(db):
    producer = _site_business(db, time_mode="day")
    db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).delete()
    _point(db, producer, ("רביעי", "12:00"))
    noon = datetime(2027, 1, 20, 10, 0, tzinfo=UTC)
    # Friday is a hand-over day too, and it closes on Wednesday.
    assert _entry(db, producer) == {"open_until": noon}
    assert _entry(db, producer, noon) == {"open_until": None}


def test_an_area_with_no_closing_time_is_not_called_closed(db):
    producer = make_producer(db)
    _area(db, producer, cutoff=("רביעי", "12:00"))
    _area(db, producer, cutoff=None)
    assert _entry(db, producer, THURSDAY_NOON) is None


def test_a_delivery_the_site_cannot_price_is_ordered_by_phone(db):
    producer = _site_business(db, weekday=SUN)
    db.add(
        ProducerOrderWindow(
            producer_id=producer.id,
            weekday=FRI,
            start_time=time(10, 0),
            end_time=time(12, 0),
            fulfilment="delivery",
        )
    )
    _area(db, producer)  # no fee anywhere
    assert _entry(db, producer) == {"open_until": THURSDAY_NOON}


def test_hours_of_a_zone_that_is_gone_are_shared_hours(db):
    producer = _site_delivery(db)
    db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).update(
        {"zone_name": "אזור שנמחק"}
    )
    _area(db, producer, cutoff=("רביעי", "12:00"))
    assert _entry(db, producer) == {
        "open_until": datetime(2027, 1, 20, 10, 0, tzinfo=UTC)
    }


def test_the_days_the_quickest_product_needs(db):
    producer = _site_business(db, lead_time_hours=2)
    db.query(Product).filter_by(producer_id=producer.id).update({"lead_days": 3})
    db.add(Product(producer_id=producer.id, name="עוגה", price_min=90, lead_days=7))
    db.add(Product(producer_id=producer.id, name="אזל", price_min=9, in_stock=False))
    db.commit()
    # Friday 22/1 less three days: until the end of Tuesday 19/1 in Israel.
    assert _entry(db, producer) == {
        "open_until": datetime(2027, 1, 19, 22, 0, tzinfo=UTC)
    }


def test_a_business_that_takes_personal_requests_is_not_called_closed(db):
    producer = _site_business(db, weekday=SUN, custom_requests=True)
    assert _entry(db, producer) is None


def test_a_point_the_site_has_no_hours_for_is_ordered_by_phone(db):
    producer = _site_business(db, weekday=SUN)
    _point(db, producer)
    on_site = db.query(ProducerLocation).filter_by(
        producer_id=producer.id, kind="pickup"
    )
    db.query(ProducerOrderWindow).filter_by(producer_id=producer.id).update(
        {"location_id": on_site.one().id}
    )
    db.commit()
    assert _entry(db, producer) == {"open_until": None}
    _point(db, producer)
    assert _entry(db, producer) is None


def _fill(db, producer, start, count, **over):
    """`count` orders waiting in the slot that starts at `start`."""
    for _ in range(count):
        db.add(
            ProductOrder(
                producer_id=producer.id,
                customer_name="דנה לוי",
                customer_phone="+972501234567",
                slot_start=start,
                slot_end=start + timedelta(hours=1),
                estimated_total_agorot=5000,
                status="pending",
                **({"fulfilment": "pickup"} | over),
            )
        )
    db.commit()


def test_nothing_in_stock_is_no_deadline_on_the_site(db):
    producer = _site_business(db)
    db.query(Product).filter_by(producer_id=producer.id).update({"in_stock": False})
    db.commit()
    assert _entry(db, producer) is None
    # The closing time she states for orders by phone still counts.
    _area(db, producer)
    assert _entry(db, producer) == {"open_until": THURSDAY_NOON}


def test_a_full_last_slot_gives_the_deadline_of_the_one_before(db):
    # Friday 22/1/2027, slots at 10:00 and 11:00 in Israel, a day's notice.
    producer = _site_business(db, auto_confirm_slot_cap=2)
    ten = datetime(2027, 1, 22, 8, 0, tzinfo=UTC)
    eleven = ten + timedelta(hours=1)
    _fill(db, producer, eleven, 1)
    _fill(
        db, producer, eleven, 3, is_custom=True, guests=10
    )  # takes no seat (MEH-4390)
    assert _entry(db, producer) == {"open_until": eleven - timedelta(days=1)}
    _fill(db, producer, eleven, 1)
    assert _entry(db, producer) == {"open_until": ten - timedelta(days=1)}


def test_every_coming_slot_full_promises_nothing(db):
    producer = _site_business(db, auto_confirm_slot_cap=1)
    now = datetime(2027, 1, 18, 8, 0, tzinfo=UTC)
    ten = datetime(2027, 1, 22, 8, 0, tzinfo=UTC)
    _fill(db, producer, ten, 1)
    _fill(db, producer, ten + timedelta(hours=1), 1)
    # What is left before the holiday is a Friday that has passed.
    assert _entry(db, producer, now=now) == {"open_until": None}


def test_every_variant_out_is_a_product_out(db):
    producer = _site_business(db)
    product = db.query(Product).filter_by(producer_id=producer.id).one()
    big = ProductVariant(product_id=product.id, name="גדול", in_stock=False)
    db.add(big)
    db.commit()
    assert _entry(db, producer) is None
    big.in_stock = True
    db.commit()
    assert _entry(db, producer) is not None


def test_a_zone_whose_coming_hours_are_full_takes_the_shared_ones(db):
    """The form gives a city hours of its own only while some are still open."""
    producer = _site_delivery(db)  # shared hours: Friday 10:00 to 12:00
    db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).update(
        {"auto_confirm_slot_cap": 1}
    )
    producer.delivery_zones = [{"name": "מרכז"}]
    _area(db, producer, cutoff=None)
    db.query(DeliveryArea).filter_by(producer_id=producer.id).update(
        {"zone_name": "מרכז"}
    )
    db.add(
        ProducerOrderWindow(
            producer_id=producer.id,
            weekday=FRI,
            start_time=time(14, 0),
            end_time=time(15, 0),
            fulfilment="delivery",
            zone_name="מרכז",
        )
    )
    db.commit()
    two = datetime(2027, 1, 22, 12, 0, tzinfo=UTC)
    assert _entry(db, producer) == {"open_until": two - timedelta(hours=2)}
    _fill(db, producer, two, 1, fulfilment="delivery", delivery_zone_name="מרכז")
    eleven = datetime(2027, 1, 22, 9, 0, tzinfo=UTC)
    assert _entry(db, producer) == {"open_until": eleven - timedelta(hours=2)}
