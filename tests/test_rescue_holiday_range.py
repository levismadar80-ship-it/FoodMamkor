"""Surprise bags: a holiday or a vacation for every pickup point at once
(PUT /producers/me/rescue/schedules/skip-range).

Each guard below was shown red against a broken build (PR body):
  - only today's routine weekdays stored      -> test_a_weekday_added_later_stays_inside_the_holiday
  - a point of another business touched       -> test_another_business_is_not_touched
  - the start bound removed                   -> test_range_cannot_reach_a_bag_that_may_be_up
  - bringing days back leaves them skipped    -> test_bring_back_removes_the_days
"""

# ruff: noqa: F811 — fixtures reused from the routine tests are injected by name.
from datetime import datetime, time, timedelta

from conftest import auth_header, make_user

from app.models.models import ProducerLocation, RescueOffer
from app.services.rescue_schedule import publish_due, save_routine, set_skip, stored
from test_meh3703_rescue_schedule import (  # noqa: F401
    _intruder,
    _routine,
    morning,
)
from test_rescue import rescue_on, shop  # noqa: F401

URL = "/producers/me/rescue/schedules/skip-range"
DAY = timedelta(days=1)


def _second_point(db, shop):
    point = ProducerLocation(
        producer_id=shop["producer"].id,
        kind="branch",
        is_primary=False,
        city="חיפה",
        address="השוק 3",
        lat=32.81,
        lng=34.99,
        location_precision="exact",
    )
    db.add(point)
    db.commit()
    return point


def _skips(db, point):
    db.refresh(point)
    routine = stored(point)
    return [] if routine is None else routine.skip_dates


class TestSkipRange:
    def test_every_point_with_a_routine_skips_the_range(
        self, client, db, shop, morning
    ):
        second = _second_point(db, shop)
        third = _second_point(db, shop)  # no routine: left as it is
        save_routine(shop["location"], _routine(), morning)
        save_routine(second, _routine(), morning)
        db.commit()
        start, end = morning + 3 * DAY, morning + 5 * DAY
        r = client.put(
            URL,
            json={"start": start.isoformat(), "end": end.isoformat()},
            headers=auth_header(shop["owner"]),
        )
        assert r.status_code == 200, r.text
        assert len(r.json()) == 3
        days = [start, start + DAY, end]
        assert _skips(db, shop["location"]) == days
        assert _skips(db, second) == days
        db.refresh(third)
        assert third.rescue_schedule is None

    def test_a_weekday_added_later_stays_inside_the_holiday(
        self, client, db, shop, morning
    ):
        # The owner sets the vacation, then adds a day to the schedule: that
        # day is inside the vacation too, so no bag goes up on it.
        first = morning + 3 * DAY
        bit = 1 << ((first.weekday() + 1) % 7)
        save_routine(shop["location"], _routine(weekdays=bit), morning)
        db.commit()
        r = client.put(
            URL,
            json={
                "start": first.isoformat(),
                "end": (first + 6 * DAY).isoformat(),
            },
            headers=auth_header(shop["owner"]),
        )
        assert r.status_code == 200, r.text
        assert _skips(db, shop["location"]) == [first + n * DAY for n in range(7)]
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        publish_due(
            db,
            today=first,
            now=datetime.combine(first, time(5, 0)),
            in_pilot=lambda city: city == "חיפה",
            location_id=shop["location"].id,
        )
        assert (
            db.query(RescueOffer)
            .filter(RescueOffer.producer_location_id == shop["location"].id)
            .count()
            == 0
        )

    def test_the_longest_holiday_fits(self, client, db, shop, morning):
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        for n in (0, 1):
            set_skip(shop["location"], morning + n * DAY, skip=True, today=morning)
        db.commit()
        r = client.put(
            URL,
            json={
                "start": (morning + 2 * DAY).isoformat(),
                "end": (morning + 120 * DAY).isoformat(),
            },
            headers=auth_header(shop["owner"]),
        )
        assert r.status_code == 200, r.text
        assert len(_skips(db, shop["location"])) == 121

    def test_a_skipped_holiday_is_not_published(self, client, db, shop, morning):
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        holiday = morning + 4 * DAY
        client.put(
            URL,
            json={"start": holiday.isoformat(), "end": holiday.isoformat()},
            headers=auth_header(shop["owner"]),
        )
        # Two days later the holiday is tomorrow: the job publishes today only.
        publish_due(
            db,
            today=holiday - DAY,
            now=datetime.combine(holiday - DAY, time(5, 0)),
            in_pilot=lambda city: city == "חיפה",
            location_id=shop["location"].id,
        )
        dates = [
            o.date
            for o in db.query(RescueOffer).filter(
                RescueOffer.producer_location_id == shop["location"].id
            )
        ]
        assert holiday not in dates
        assert holiday - DAY in dates

    def test_bring_back_removes_the_days(self, client, db, shop, morning):
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        body = {
            "start": (morning + 3 * DAY).isoformat(),
            "end": (morning + 4 * DAY).isoformat(),
        }
        client.put(URL, json=body, headers=auth_header(shop["owner"]))
        r = client.put(
            URL, json={**body, "skip": False}, headers=auth_header(shop["owner"])
        )
        assert r.status_code == 200, r.text
        assert _skips(db, shop["location"]) == []

    def test_range_cannot_reach_a_bag_that_may_be_up(self, client, db, shop, morning):
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        r = client.put(
            URL,
            json={
                "start": (morning + DAY).isoformat(),
                "end": (morning + 3 * DAY).isoformat(),
            },
            headers=auth_header(shop["owner"]),
        )
        assert r.status_code == 422
        assert _skips(db, shop["location"]) == []

    def test_range_too_far_or_backwards_is_refused(self, client, db, shop, morning):
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        far = client.put(
            URL,
            json={
                "start": (morning + 3 * DAY).isoformat(),
                "end": (morning + 121 * DAY).isoformat(),
            },
            headers=auth_header(shop["owner"]),
        )
        assert far.status_code == 422
        backwards = client.put(
            URL,
            json={
                "start": (morning + 5 * DAY).isoformat(),
                "end": (morning + 3 * DAY).isoformat(),
            },
            headers=auth_header(shop["owner"]),
        )
        assert backwards.status_code == 422
        assert _skips(db, shop["location"]) == []

    def test_another_business_is_not_touched(self, client, db, shop, morning):
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        intruder = _intruder(db)
        r = client.put(
            URL,
            json={
                "start": (morning + 3 * DAY).isoformat(),
                "end": (morning + 4 * DAY).isoformat(),
            },
            headers=auth_header(intruder),
        )
        assert r.status_code == 200
        assert r.json() == []
        assert _skips(db, shop["location"]) == []

    def test_no_login_is_401_and_a_consumer_is_403(self, client, db, shop, morning):
        save_routine(shop["location"], _routine(), morning)
        db.commit()
        body = {
            "start": (morning + 3 * DAY).isoformat(),
            "end": (morning + 4 * DAY).isoformat(),
        }
        assert client.put(URL, json=body).status_code == 401
        consumer = make_user(db, email="buyer@example.com", role="consumer")
        r = client.put(URL, json=body, headers=auth_header(consumer))
        assert r.status_code == 403
        assert _skips(db, shop["location"]) == []
