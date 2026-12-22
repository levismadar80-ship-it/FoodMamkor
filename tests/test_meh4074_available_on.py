"""MEH-4074 — «מתי?»: GET /producers?available_on=YYYY-MM-DD (Sapir 22/12/2026).

One question for every way to receive: a delivery day, a pickup day, opening
hours, or an open site-order slot. A business that stated no day stays, last,
marked `date_match: "arrangement"`; one whose stated days all miss is left out.

Discrimination: each rule has a business that WOULD match without it. Drop the
closed-day step → the closed case is red; the cutoff → the cutoff case; the
same-row city test → the other-city case; the order key → the paging case.
"""

import uuid
from datetime import date, datetime, time

import pytest

from app.config import settings
from app.models.catalog import DeliveryArea, Product, ProducerLocation
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services import available_on, order_date_filter, producer_listing
from tests.conftest import add_main_address, make_producer

# Tuesday 1/12/2026, 10:00 in Israel. Wednesday 2/12, Friday 4/12.
NOW_UTC = datetime(2026, 12, 1, 8, 0)
TODAY, WEDNESDAY, FRIDAY = "2026-12-01", "2026-12-02", "2026-12-04"


@pytest.fixture(autouse=True)
def frozen(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    monkeypatch.setattr(available_on, "utc_now", lambda: NOW_UTC)
    monkeypatch.setattr(order_date_filter, "utc_now", lambda: NOW_UTC)
    for module in (order_date_filter, producer_listing):
        monkeypatch.setattr(module, "israel_today", lambda: date(2026, 12, 1))


def _business(db, **fields):
    """No way to receive until a test adds one."""
    fields = {
        "offers_delivery": False,
        "has_physical_location": True,
        "opening_hours": None,
        "by_arrangement": False,
        **fields,
    }
    producer = make_producer(db, name=f"משק {uuid.uuid4().hex[:6]}")
    for key, value in fields.items():
        setattr(producer, key, value)
    db.commit()
    return producer


def _delivers(db, days, city="חיפה", **area):
    producer = _business(db, offers_delivery=True)
    db.add(DeliveryArea(producer_id=producer.id, city=city, delivery_days=days, **area))
    db.commit()
    return producer


def _point(db, days, city="חיפה", producer=None, **fields):
    producer = producer or _business(db)
    db.add(
        ProducerLocation(
            producer_id=producer.id, kind="pickup", city=city, pickup_days=days, **fields
        )
    )
    db.commit()
    return producer


def _match(client, day, **params):
    res = client.get("/producers", params={"available_on": day, **params})
    assert res.status_code == 200, res.text
    rows = res.json()
    assert res.headers["X-Total-Count"] == str(len(rows))
    return {row["id"]: row["date_match"] for row in rows}


def test_every_way_to_receive_counts(client, db):
    assert _match(client, WEDNESDAY) == {}  # 0
    delivery = _delivers(db, ["רביעי"])
    assert _match(client, WEDNESDAY) == {str(delivery.id): "day"}  # 1
    pickup = _point(db, ["רביעי"])
    store = _business(db, opening_hours="Sun-Thu 09:00-18:00")
    _delivers(db, ["שישי"])
    _point(db, ["שישי"])
    _business(db, opening_hours="Fri 08:00-13:00")
    assert _match(client, WEDNESDAY) == {
        str(p.id): "day" for p in (delivery, pickup, store)
    }


def test_a_single_day_row_saved_before_several_days_counts(client, db):
    old = _delivers(db, None, delivery_day="רביעי")
    assert _match(client, WEDNESDAY) == {str(old.id): "day"}


def test_no_stated_day_is_kept_last_across_pages(client, db):
    # Created last, so newest-first would put them on the first page.
    by_day = [_delivers(db, ["רביעי"]) for _ in range(2)]
    ask = [
        _delivers(db, None),
        _point(db, None),
        _business(db, by_arrangement=True, opening_hours="Sun-Thu 09:00-18:00"),
        _business(db, offers_delivery=True, delivery_nationwide=True),
    ]
    pages = [
        client.get(
            "/producers", params={"available_on": WEDNESDAY, "limit": 2, "offset": o}
        ).json()
        for o in (0, 2, 4)
    ]
    rows = [row for page in pages for row in page]
    assert [r["date_match"] for r in rows] == ["day"] * 2 + ["arrangement"] * 4
    assert {r["id"] for r in rows[:2]} == {str(p.id) for p in by_day}
    assert {r["id"] for r in rows[2:]} == {str(p.id) for p in ask}


def test_arrangement_stays_last_when_sorted_by_distance(client, db):
    near = _point(db, None, lat=32.80, lng=34.99)
    far = _point(db, ["רביעי"], lat=32.90, lng=35.10)
    for params in (
        {"sort": "distance"},
        {"radius_km": 50},
    ):
        got = _match(client, WEDNESDAY, lat=32.80, lng=34.99, **params)
        assert list(got) == [str(far.id), str(near.id)], params


def test_arrangement_stays_last_in_a_text_search(client, db):
    day = _delivers(db, ["רביעי"])
    ask = _delivers(db, None)  # newer, so the search's own order puts it first
    assert list(_match(client, WEDNESDAY, q="משק")) == [str(day.id), str(ask.id)]


def test_a_nationwide_business_with_a_day_for_one_city_is_kept(client, db):
    # The city it lists is on Fridays; the rest of the country has no day.
    shop = _delivers(db, ["שישי"])
    shop.delivery_nationwide = True
    db.commit()
    assert _match(client, WEDNESDAY) == {str(shop.id): "arrangement"}
    assert _match(client, WEDNESDAY, delivery_city="עכו") == {
        str(shop.id): "arrangement"
    }
    assert _match(client, WEDNESDAY, delivery_city="חיפה") == {}
    assert _match(client, FRIDAY) == {str(shop.id): "day"}


def test_the_city_and_the_day_are_on_the_same_row(client, db):
    other_city = _delivers(db, ["רביעי"], city="עכו")
    db.add(DeliveryArea(producer_id=other_city.id, city="חיפה", delivery_days=["שישי"]))
    db.commit()
    here = _delivers(db, ["רביעי"])
    assert _match(client, WEDNESDAY, delivery_city="חיפה") == {str(here.id): "day"}
    assert _match(client, WEDNESDAY, near_city="חיפה") == {str(here.id): "day"}


def test_a_delivery_city_asks_about_delivery_only(client, db):
    both = _delivers(db, ["שישי"])
    _point(db, ["רביעי"], producer=both)
    assert _match(client, WEDNESDAY, delivery_city="חיפה") == {}
    assert _match(client, WEDNESDAY, near_city="חיפה") == {str(both.id): "day"}
    assert _match(client, WEDNESDAY, pickup_points="true") == {str(both.id): "day"}


def test_a_pickup_point_in_another_city_does_not_answer_for_this_one(client, db):
    shop = _point(db, ["רביעי"], city="עכו")
    _point(db, ["שישי"], city="חיפה", producer=shop)
    assert _match(client, WEDNESDAY, near_city="חיפה") == {}
    assert _match(client, FRIDAY, near_city="חיפה") == {str(shop.id): "day"}


def test_a_past_order_cutoff_hides_the_day(client, db):
    late = _delivers(db, ["רביעי"], order_cutoff_day="שני", order_cutoff_time="18:00")
    open_ = _delivers(db, ["רביעי"], order_cutoff_day="שלישי", order_cutoff_time="18:00")
    assert _match(client, WEDNESDAY) == {str(open_.id): "day"}
    assert str(late.id) in _match(client, "2026-12-09")


def test_a_closed_day_a_vacation_and_a_later_opening_hide_the_business(client, db):
    closed, away, soon = (_point(db, None) for _ in range(3))
    closed.special_hours = {WEDNESDAY: {"ranges": []}}
    away.availability_state, away.vacation_until = "on_vacation", date(2026, 12, 3)
    soon.opening_date = date(2026, 12, 3)
    db.commit()
    assert _match(client, WEDNESDAY) == {}
    assert set(_match(client, FRIDAY)) == {str(p.id) for p in (closed, away, soon)}


def test_today_counts_a_store_only_until_it_closes(client, db):
    _business(db, opening_hours="Tue 07:00-09:30")  # closed half an hour ago
    later = _business(db, opening_hours="Tue 07:00-09:30 16:00-19:00")
    assert _match(client, TODAY) == {str(later.id): "day"}


def test_hours_nobody_can_read_are_arrangement(client, db):
    odd = _business(db, opening_hours="לפי מזג האוויר")
    assert _match(client, WEDNESDAY) == {str(odd.id): "arrangement"}


def test_a_business_that_stated_nothing_is_arrangement_as_on_its_card(client, db):
    # Real case, 22/12: «הסופגניות של ניב» has an address and nothing else, and
    # its card says «בתיאום מראש»; the first version of this filter hid it.
    silent = _business(db, city="חיפה")
    friday_only = _delivers(db, ["שישי"])  # an address too, but it did state a day
    assert _match(client, WEDNESDAY) == {str(silent.id): "arrangement"}
    assert _match(client, WEDNESDAY, near_city="חיפה") == {str(silent.id): "arrangement"}
    assert _match(client, WEDNESDAY, near_city="עכו") == {}
    assert str(friday_only.id) not in _match(client, WEDNESDAY)


def test_a_stopped_delivery_leaves_no_trace(client, db):
    stopped = _delivers(db, ["רביעי"])
    stopped.offers_delivery = False
    db.commit()
    db.add(ProducerLocation(producer_id=stopped.id, kind="pickup", pickup_days=["שישי"]))
    db.commit()
    assert _match(client, WEDNESDAY) == {}


def test_site_orders_answer_from_their_slots(client, db):
    shop = _business(db)
    db.add_all(
        [
            ProducerOrderSettings(
                producer_id=shop.id,
                enabled=True,
                business_id_number="512345678",
                slot_minutes=60,
                lead_time_hours=2,
            ),
            ProducerOrderWindow(
                producer_id=shop.id,
                weekday=3,
                start_time=time(10, 0),
                end_time=time(12, 0),
                fulfilment="pickup",
            ),
            Product(producer_id=shop.id, name="חלה", price_min=20),
        ]
    )
    add_main_address(db, shop, commit=False)
    db.commit()
    assert _match(client, WEDNESDAY) == {str(shop.id): "day"}
    assert _match(client, FRIDAY) == {}
    # Past how far ahead it takes orders (14 days): its Wednesdays are not
    # open yet, so it stays, last; its Fridays never will be.
    assert _match(client, "2026-12-30") == {str(shop.id): "arrangement"}
    assert _match(client, "2026-12-25") == {}
    assert _match(client, "2026-12-30", delivery_city="חיפה") == {}
    # Walking into the store that day is a day, so it is in one group only.
    shop.opening_hours = "Sun-Thu 09:00-18:00"
    db.commit()
    assert _match(client, "2026-12-30") == {str(shop.id): "day"}


def test_without_the_filter_nothing_is_marked(client, db):
    _delivers(db, ["רביעי"])
    assert [r["date_match"] for r in client.get("/producers").json()] == [None]


@pytest.mark.parametrize("day", ["2026-11-30", "2027-01-31", "מחר"])
def test_a_day_out_of_range_is_refused(client, db, day):
    assert client.get("/producers", params={"available_on": day}).status_code == 422
