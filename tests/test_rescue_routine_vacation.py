"""The weekly basket respects the vacation and closed dates (Refs MEH-4467).

A business that set a vacation on its page kept getting surprise bags
published by its weekly routine: the bags screen has a «חג או חופשה» of its
own, and nothing said the two were separate. Site orders already read the
page's dates (product_order_menu.closed_days); the routine now does too.
"""

from app.services.rescue_schedule import no_bag_days, publish_due
from app.services.rescue_schedule import stored as stored_routine
from test_meh3703_rescue_schedule import DAY, THU, THU_MORNING, _bags, _pilot, _set
from test_rescue import rescue_on, shop  # noqa: F401

# ruff: noqa: F811 — the fixtures imported above are test parameters by name.


def _publish(db, shop):
    db.commit()
    publish_due(db, today=THU, now=THU_MORNING, in_pilot=_pilot)
    return [b.date for b in _bags(db, shop["location"])]


def _no_bag(db, shop):
    location = shop["location"]
    return no_bag_days(db, location, stored_routine(location), THU, THU + DAY)


def test_control_an_open_business_gets_both_days(db, shop):
    _set(db, shop["location"])
    assert _publish(db, shop) == [THU, THU + DAY]


def test_no_bag_goes_up_during_a_vacation(db, shop):
    _set(db, shop["location"])
    shop["producer"].availability_state = "on_vacation"
    shop["producer"].vacation_until = THU
    assert _publish(db, shop) == [THU + DAY]  # back the day after
    assert _no_bag(db, shop) == [THU]


def test_no_bag_goes_up_while_closed_with_no_return_date(db, shop):
    _set(db, shop["location"])
    shop["producer"].availability_state = "on_vacation"
    shop["producer"].vacation_until = None
    assert _publish(db, shop) == []


def test_a_date_marked_closed_is_skipped_and_one_with_other_hours_is_not(db, shop):
    _set(db, shop["location"])
    shop["producer"].special_hours = {
        THU.isoformat(): {"ranges": [{"open": "08:00", "close": "13:00"}]},
        (THU + DAY).isoformat(): {"ranges": []},
    }
    assert _publish(db, shop) == [THU]
    assert _no_bag(db, shop) == [THU + DAY]
