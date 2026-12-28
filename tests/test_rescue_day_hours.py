"""Surprise-bag routine: a weekday with its own pickup hours or number of
bags (`day_hours`), as TGTG's Schedule tab sets them per weekday.

CLOCK BASIS (testing.md): the service takes `today` and `now` as arguments;
every case passes a fixed Israel date and UTC instant. Thursday 10/12/2026,
tomorrow is Friday.

Shown red against a broken build (PR body):
  - _bag_for reading the routine line, not plan_for -> test_friday_publishes_its_own_hours_and_bags
  - day_hours of an unticked day kept              -> test_a_day_taken_off_the_routine_drops_its_row
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.
from datetime import UTC, date, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.schemas.rescue_schedule import RescueScheduleIn, weekday_bit
from app.services.rescue_schedule import publish_due, save_routine
from app.models.models import RescueOffer
from conftest import auth_header
from test_rescue import rescue_on, shop  # noqa: F401

DAY = timedelta(days=1)
THU = date(2026, 12, 10)
FRI = THU + DAY
THU_MORNING = datetime(2026, 12, 10, 7, 0, tzinfo=UTC)


def _pilot(city):
    return city == "חיפה"


def _routine(**over):
    body = {
        "weekdays": 127,
        "pickup_start": "18:00",
        "pickup_end": "20:00",
        "qty": 4,
        "price_agorot": 1500,
    }
    body.update(over)
    return RescueScheduleIn(**body)


FRIDAY_SHORT = {
    "weekday": weekday_bit(FRI),
    "pickup_start": "12:00",
    "pickup_end": "13:30",
    "qty": 7,
}


class TestPlan:
    def test_friday_publishes_its_own_hours_and_bags(self, db, shop):
        save_routine(shop["location"], _routine(day_hours=[FRIDAY_SHORT]), THU)
        db.commit()
        assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 2
        bags = (
            db.query(RescueOffer)
            .filter(RescueOffer.producer_location_id == shop["location"].id)
            .order_by(RescueOffer.date)
            .all()
        )
        thu, fri = bags
        # Thursday keeps the routine line: 18:00 Israel = 16:00 UTC, 4 bags.
        assert (thu.pickup_start, thu.qty_total) == (datetime(2026, 12, 10, 16, 0, tzinfo=UTC), 4)
        # Friday has its own row: 12:00–13:30 Israel = 10:00–11:30 UTC, 7 bags.
        assert fri.pickup_start == datetime(2026, 12, 11, 10, 0, tzinfo=UTC)
        assert fri.pickup_end == datetime(2026, 12, 11, 11, 30, tzinfo=UTC)
        assert (fri.qty_total, fri.qty_left) == (7, 7)
        # The cancel cut-off follows the day's own start (60 minutes default).
        assert fri.cancel_until == datetime(2026, 12, 11, 9, 0, tzinfo=UTC)

    def test_a_day_taken_off_the_routine_drops_its_row(self):
        thursdays_only = weekday_bit(THU)
        r = _routine(weekdays=thursdays_only, day_hours=[FRIDAY_SHORT])
        assert r.day_hours == []

    def test_a_day_twice_is_refused(self):
        with pytest.raises(ValidationError):
            _routine(day_hours=[FRIDAY_SHORT, FRIDAY_SHORT])

    def test_a_row_naming_two_days_is_refused(self):
        with pytest.raises(ValidationError):
            _routine(day_hours=[{**FRIDAY_SHORT, "weekday": 3}])

    def test_a_row_whose_window_ends_before_it_starts_is_refused(self):
        with pytest.raises(ValidationError):
            _routine(day_hours=[{**FRIDAY_SHORT, "pickup_end": "11:00"}])

    def test_plan_for_a_day_without_a_row_is_the_routine_line(self):
        r = _routine(day_hours=[FRIDAY_SHORT])
        plan = r.plan_for(THU)
        assert (plan.pickup_start, plan.pickup_end, plan.qty) == ("18:00", "20:00", 4)


class TestRoute:
    def test_the_owner_saves_and_reads_back_the_day_rows(
        self, client, db, shop, rescue_on
    ):
        url = f"/producers/me/rescue/locations/{shop['location'].id}/schedule"
        body = {
            "weekdays": 127,
            "pickup_start": "18:00",
            "pickup_end": "20:00",
            "qty": 4,
            "price_agorot": 1500,
            "day_hours": [FRIDAY_SHORT],
        }
        r = client.put(url, json=body, headers=auth_header(shop["owner"]))
        assert r.status_code == 200, r.text
        assert r.json()["schedule"]["day_hours"] == [FRIDAY_SHORT]
        listed = client.get(
            "/producers/me/rescue/schedules", headers=auth_header(shop["owner"])
        ).json()
        assert listed[0]["schedule"]["day_hours"] == [FRIDAY_SHORT]
