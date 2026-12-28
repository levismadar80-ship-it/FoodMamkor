"""MEH-4423 — the rescue routine keeps a Shabbat-observant business's rest.

The business-types audit (docs/audits/2026-12-business-types-features.md)
found that a weekly «שקית הצלה» routine published a bag on any ticked day,
festival or Friday evening included, though the same business had told the
order settings it keeps Shabbat. A weekday tick cannot avoid a festival on a
Tuesday, so the routine now skips a window that touches the rest time (the
same windows product-order slots use) when the business keeps Shabbat.
"""

from datetime import datetime, time, timedelta

import pytest

from app.models.product_orders import ProducerOrderSettings
from app.services.hebrew_calendar import festival_days
from app.services.rescue_routine_writes import RoutineCall, schedule_row
from app.services.rescue_schedule import publish_due
from test_meh3703_rescue_schedule import (
    DAY,
    THU,
    THU_MORNING,
    _bags,
    _pilot,
    _set,
)
from test_rescue import rescue_on, shop  # noqa: F401

# ruff: noqa: F811 — the fixtures imported above are test parameters by name.


def _observant(db, shop, value=True):
    db.add(ProducerOrderSettings(producer_id=shop["producer"].id, shabbat_observant=value))
    db.commit()


def test_friday_evening_is_skipped_for_a_business_that_keeps_shabbat(db, shop):
    _observant(db, shop)
    _set(db, shop["location"])  # every day, 18:00–20:00
    assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 1
    assert [b.date for b in _bags(db, shop["location"])] == [THU]


def test_a_friday_morning_window_still_publishes(db, shop):
    # 14:00 on the eve is where the rest window opens; 09:00–11:00 is before it.
    _observant(db, shop)
    _set(db, shop["location"], pickup_start="09:00", pickup_end="11:00")
    now = THU_MORNING - timedelta(hours=1)  # 08:00 Israel, Thursday's window ahead
    assert publish_due(db, today=THU, now=now, in_pilot=_pilot) == 2
    assert [b.date for b in _bags(db, shop["location"])] == [THU, THU + DAY]


def test_control_a_business_that_does_not_keep_shabbat_gets_friday(db, shop):
    _observant(db, shop, value=False)
    _set(db, shop["location"])
    assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 2


def test_a_festival_on_a_weekday_is_skipped(db, shop):
    # The first festival day of 2027 that falls Sunday–Thursday, with the day
    # before it an ordinary weekday; publish from the eve's morning.
    fest = min(
        d
        for d in festival_days(2027)
        if d.weekday() in (6, 0, 1, 2, 3) and (d - DAY) not in festival_days(2027)
    )
    eve = fest - DAY
    assert eve == _festival_eve()
    _observant(db, shop)
    # 09:00–11:00: the eve's window is before 14:00, the festival's is inside.
    _set(db, shop["location"], today=eve, pickup_start="09:00", pickup_end="11:00")
    now = datetime.combine(eve, time(5, 0))  # 07:00 Israel, as naive UTC
    assert publish_due(db, today=eve, now=now, in_pilot=_pilot) == 1
    assert [b.date for b in _bags(db, shop["location"])] == [eve]


def _festival_eve():
    fest = min(
        d
        for d in festival_days(2027)
        if d.weekday() in (6, 0, 1, 2, 3) and (d - DAY) not in festival_days(2027)
    )
    return fest - DAY


def test_control_a_festival_still_publishes_for_a_business_that_does_not_keep_shabbat(db, shop):
    eve = _festival_eve()
    _observant(db, shop, value=False)
    _set(db, shop["location"], today=eve, pickup_start="09:00", pickup_end="11:00")
    assert publish_due(db, today=eve, now=datetime.combine(eve, time(5, 0)), in_pilot=_pilot) == 2


def test_no_order_settings_row_reads_as_not_observant(db, shop):
    _set(db, shop["location"])
    assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 2


def test_a_friday_window_ending_exactly_at_14_publishes(db, shop):
    # The rest window opens at 14:00 on the eve; a window that ends then does
    # not touch it (strict comparison, same as product-order slots).
    _observant(db, shop)
    _set(db, shop["location"], pickup_start="12:00", pickup_end="14:00")
    assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 2


def test_a_friday_window_ending_one_minute_after_14_is_skipped(db, shop):
    _observant(db, shop)
    _set(db, shop["location"], pickup_start="12:00", pickup_end="14:01")
    assert publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot) == 1


def test_a_saturday_night_window_after_21_publishes(db, shop):
    # Today = Saturday 12/12/2026; the rest window closes at 21:00.
    sat = THU + 2 * DAY
    _observant(db, shop)
    _set(db, shop["location"], today=sat, pickup_start="21:00", pickup_end="23:00")
    now = datetime.combine(sat, time(7, 0))
    assert publish_due(db, today=sat, now=now, in_pilot=_pilot) == 2


# --- What the dashboard promises, and the business's own closed days ---------


def _closed(db, shop, today=THU):
    call = RoutineCall(today=today, now=THU_MORNING, in_pilot=_pilot)
    return schedule_row(db, shop["location"], call).closed_days


def test_the_dashboard_is_told_the_rest_days_the_routine_leaves_out(db, shop):
    # The «מחר» card and the list of coming days read closed_days: without the
    # Friday in it, Thursday's card promised a bag that never went up.
    _observant(db, shop)
    _set(db, shop["location"])
    fri, sat = THU + DAY, THU + 2 * DAY
    assert _closed(db, shop) == [fri, sat, fri + 7 * DAY, sat + 7 * DAY]


def test_control_no_rest_days_for_a_business_that_works_on_shabbat(db, shop):
    _observant(db, shop, value=False)
    _set(db, shop["location"])
    assert _closed(db, shop) == []


def _on_vacation(shop):
    shop["producer"].availability_state = "on_vacation"
    shop["producer"].vacation_until = THU


def _closed_temporarily(shop):
    shop["producer"].availability_state = "on_vacation"
    shop["producer"].vacation_until = None


def _special_closed_day(shop):
    shop["producer"].special_hours = {THU.isoformat(): {"ranges": []}}


def _opens_tomorrow(shop):
    shop["producer"].opening_date = THU + DAY


@pytest.mark.parametrize(
    ("close", "left"),
    [
        (_on_vacation, [THU + DAY]),
        (_closed_temporarily, []),
        (_special_closed_day, [THU + DAY]),
        (_opens_tomorrow, [THU + DAY]),
    ],
)
def test_the_routine_publishes_nothing_while_the_business_is_closed(db, shop, close, left):
    # The same calendar product orders read (product_order_menu.closed_days):
    # a page that says «בחופשה» must not sell a bag for that day.
    _set(db, shop["location"])
    close(shop)
    db.commit()
    publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot)
    assert [b.date for b in _bags(db, shop["location"])] == left
    assert THU in _closed(db, shop)
