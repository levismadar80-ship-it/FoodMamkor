"""
Module:   test_evening_reminder_hour
Purpose:  The evening-before emails (a registration, a group-buy pickup, the
          business's «מחר אצלכם») never leave inside Shabbat or a festival
          when a working hour lies before it, and each day has exactly one run
          that sends.
Related:  backend/app/services/hebrew_calendar.py (evening_hour),
          backend/app/services/job_heartbeat.py (the three crons)
History:  MEH-4467 (creation; Friday's reminders left at 17:00, after Shabbat
          began in winter)
"""

from datetime import date, datetime, timedelta

import pytest

from app.services import (
    group_buy_pickup_reminder,
    job_heartbeat,
    owner_tomorrow_email,
    registration_reminders,
)
from app.services.hebrew_calendar import evening_hour, is_evening_hour, is_rest_day


def _hours(cron: str) -> list[int]:
    return [int(h) for h in cron.split()[1].split(",")]


@pytest.mark.parametrize(
    ("day", "hour"),
    [
        (date(2026, 12, 23), 17),  # Wednesday
        (date(2026, 12, 25), 12),  # Friday
        (date(2026, 12, 26), 21),  # Shabbat
        (date(2027, 4, 21), 12),  # Pesach eve, a Wednesday
        (date(2027, 4, 22), 21),  # Pesach, a Thursday
        (date(2027, 6, 11), 21),  # Shavuot on a Friday, Shabbat after it
    ],
)
def test_the_hour_of_each_kind_of_day(day, hour):
    assert evening_hour(day, 17) == hour


@pytest.mark.parametrize(
    ("cron", "ordinary", "late"),
    [
        (
            job_heartbeat.REGISTRATION_REMINDER_CRON,
            job_heartbeat.EVENING_REMINDER_HOUR,
            3,
        ),
        (
            job_heartbeat.GROUP_BUY_PICKUP_REMINDER_CRON,
            job_heartbeat.EVENING_REMINDER_HOUR,
            3,
        ),
        (job_heartbeat.OWNER_TOMORROW_CRON, owner_tomorrow_email.SEND_HOUR, 0),
    ],
    ids=["registration", "pickup", "owner"],
)
def test_every_day_of_two_years_has_exactly_one_run(cron, ordinary, late):
    day = date(2026, 1, 1)
    while day < date(2028, 1, 1):
        due = [
            hour
            for hour in _hours(cron)
            if is_evening_hour(
                datetime(day.year, day.month, day.day, hour), ordinary, late
            )
        ]
        assert len(due) == 1, day
        if not is_rest_day(day) and is_rest_day(day + timedelta(days=1)):
            assert due == [12], day
        day += timedelta(days=1)


@pytest.mark.parametrize(
    ("now", "runs"),
    [
        (datetime(2026, 12, 25, 12), True),
        (datetime(2026, 12, 25, 17), False),
        (datetime(2026, 12, 23, 17), True),
        (datetime(2026, 12, 23, 19), True),  # a deploy over 17:00 runs it late
        (datetime(2026, 12, 23, 21), False),
    ],
    ids=["friday-noon", "friday-17", "weekday-17", "weekday-late", "weekday-21"],
)
@pytest.mark.parametrize(
    ("job", "module", "service"),
    [
        (
            "run_registration_reminder_job",
            registration_reminders,
            "send_registration_reminders",
        ),
        (
            "run_group_buy_pickup_reminder_job",
            group_buy_pickup_reminder,
            "send_pickup_reminders",
        ),
    ],
    ids=["registration", "pickup"],
)
def test_the_job_sends_only_at_the_hour_of_the_day(  # noqa: PLR0913
    monkeypatch, now, runs, job, module, service
):
    sent = []
    monkeypatch.setattr("app.utils.clock.israel_now", lambda: now)
    monkeypatch.setattr(module, service, lambda db: sent.append(1) or 0)
    # The same evening job also asks for reviews (its own test file).
    monkeypatch.setattr(registration_reminders, "send_review_requests", lambda db: 0)
    getattr(module, job)()
    assert bool(sent) is runs
