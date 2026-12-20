"""
Calendar edge dates: 29 February, the last day of a month or a year, and the
two nights a year Israel moves its clock.

Why: date code that is right on every ordinary day fails on these. Microsoft
Azure was down most of 29/02/2012 because a certificate was issued "one year
from today" for 29/02/2013, a date that does not exist. Mehamakor's other tests
cover business days and the Hebrew calendar with property tests
(test_meh3295_properties.py) and the published festival dates
(test_meh3296_order_notifications.py); this file pins the edge days those draw
only by chance.

Every expected value is worked out by hand from the calendar, not read back
from the code under test.
"""

from datetime import date, datetime, timezone

import pytest

from app.services.billing_summary import Month
from app.services.product_order_clock import active_deadline
from app.utils import clock
from app.utils.clock import ISRAEL_TZ, business_days_between

UTC = timezone.utc


# --- israel_today: the UTC evening that is already tomorrow in Israel --------


@pytest.mark.parametrize(
    ("utc_now", "expected"),
    [
        # Winter (UTC+2): 22:30 UTC is 00:30 the next Israel day.
        (datetime(2028, 2, 28, 22, 30, tzinfo=UTC), date(2028, 2, 29)),  # leap day
        (datetime(2027, 2, 28, 22, 30, tzinfo=UTC), date(2027, 3, 1)),  # no 29th
        (datetime(2026, 12, 31, 22, 30, tzinfo=UTC), date(2027, 1, 1)),  # new year
        (datetime(2026, 12, 31, 21, 30, tzinfo=UTC), date(2026, 12, 31)),
        # Summer (UTC+3): 21:30 UTC is 00:30 the next Israel day.
        (datetime(2027, 6, 30, 21, 30, tzinfo=UTC), date(2027, 7, 1)),
        (datetime(2027, 6, 30, 20, 30, tzinfo=UTC), date(2027, 6, 30)),
    ],
)
def test_israel_today_turns_over_at_israel_midnight(monkeypatch, utc_now, expected):
    class _Frozen(datetime):
        @classmethod
        def now(cls, tz=None):
            return utc_now.astimezone(tz) if tz else utc_now.replace(tzinfo=None)

    monkeypatch.setattr(clock, "datetime", _Frozen)
    assert clock.israel_today() == expected


# --- Month: December → January and back, and a month that starts on a leap day


def test_month_after_december_is_january_of_the_next_year():
    assert Month(2026, 12).next() == Month(2027, 1)
    assert Month(2027, 1).previous() == Month(2026, 12)


def test_february_of_a_leap_year_ends_after_the_29th():
    feb = Month(2028, 2)
    # Every instant of 29/02/2028 in Israel falls inside February. Month has
    # no month-length math today; this holds any future "start + N days" to it.
    leap_day_noon = datetime(2028, 2, 29, 12, tzinfo=ISRAEL_TZ)
    assert feb.start() <= leap_day_noon < feb.next().start()
    assert feb.next().start() == datetime(2028, 3, 1, tzinfo=ISRAEL_TZ)


def test_month_boundaries_are_israel_midnight_in_both_seasons():
    # 1 November is winter time (+2), 1 July summer time (+3).
    assert Month(2026, 11).start().astimezone(UTC) == datetime(
        2026, 10, 31, 22, tzinfo=UTC
    )
    assert Month(2027, 7).start().astimezone(UTC) == datetime(
        2027, 6, 30, 21, tzinfo=UTC
    )


def test_parse_refuses_a_month_that_does_not_exist():
    with pytest.raises(ValueError):
        Month.parse("2027-13")
    with pytest.raises(ValueError):
        Month.parse("2027-00")
    assert Month.parse("2028-02") == Month(2028, 2)
    assert Month.parse("2026-12").next().label() == "2027-01"


# --- business days across 29 February and the new year -------------------------


def test_business_days_count_the_leap_day():
    # The range is (start, end]. Mon 28/02/2028 → Wed 01/03/2028: Tue 29/02
    # and Wed 01/03 count.
    assert business_days_between(date(2028, 2, 28), date(2028, 3, 1)) == 2
    # Sun 27/02/2028 → Sun 05/03/2028: Mon–Thu (29/02 among them) and Sun 05/03.
    assert business_days_between(date(2028, 2, 27), date(2028, 3, 5)) == 5


def test_business_days_across_the_new_year():
    # (Thu 31/12/2026, Sun 03/01/2027]: Fri and Sat do not count, Sun does.
    assert business_days_between(date(2026, 12, 31), date(2027, 1, 3)) == 1


# --- the order answer clock: real hours on the nights the clock moves ---------


def test_answer_clock_on_the_weekend_summer_time_ends():
    # Shabbat 23–24/10/2026 is still summer time (+3): it closes Saturday
    # 21:00 Israel = 18:00 UTC. A request made inside it counts from there.
    # Israel then leaves summer time on Sunday 25/10 at 02:00, and the 24
    # hours that follow are 24 real hours: Sunday 18:00 UTC.
    start = datetime(2026, 10, 23, 12, 0, tzinfo=UTC)  # Fri 15:00 Israel, in Shabbat
    assert active_deadline(start, 24) == datetime(2026, 10, 25, 18, 0, tzinfo=UTC)


def test_answer_clock_on_the_weekend_summer_time_starts():
    # Israel enters summer time on Friday 26/03/2027 at 02:00, so that
    # Shabbat opens Friday 14:00 Israel = 11:00 UTC (not 12:00, as it would in
    # winter) and closes Saturday 21:00 Israel = 18:00 UTC.
    # Thursday 12:00 UTC has 23 hours before it opens; the 24th hour runs
    # after it closes: Saturday 19:00 UTC.
    start = datetime(2027, 3, 25, 12, 0, tzinfo=UTC)
    assert active_deadline(start, 24) == datetime(2027, 3, 27, 19, 0, tzinfo=UTC)


def test_answer_clock_sanity_across_the_leap_day():
    # Mon 28/02/2028 08:00 UTC + 30 h = Tue 29/02/2028 14:00 UTC. No rest day.
    start = datetime(2028, 2, 28, 8, 0, tzinfo=UTC)
    assert active_deadline(start, 30) == datetime(2028, 2, 29, 14, 0, tzinfo=UTC)
