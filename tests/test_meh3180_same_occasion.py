"""MEH-3180 and MEH-4467 on one edit: what the guests are told and what the
business is charged follow one rule. One guest on one day is one booking.
"""

from datetime import time, timedelta

import pytest

from app.models.billing import BillableEvent
from app.models.models import GroupBuyCommit, Registration
from app.services import billing_ledger, booking_cancellations
from app.services.date_rules import is_under_way
from app.services.group_buy_delist import cancel_live_group_buys
from app.utils.clock import israel_today, utc_now
from fastapi import BackgroundTasks
from test_meh2503_delete_with_group_buys import _business, _group, _join
from test_meh3180_void_after_redate import (  # noqa: F401 — fixture
    _day,
    _Item,
    _no_emails,
)

pytestmark = pytest.mark.usefixtures("noon_in_israel")


DANA = "dana@example.com"


def _started(item, end=None):
    """It began at 00:01 today, with Dana signed up."""
    item.item.event_date, item.item.event_time = israel_today(), time(0, 1)
    if end:
        item.item.end_time = end
    item.db.query(BillableEvent).update({"item_date": israel_today()})
    item.db.commit()


def _standing(item):
    item.db.expire_all()
    rows = item.db.query(Registration.email, Registration.status)
    return [status for email, status in rows if email == DANA]


@pytest.fixture(params=["events", "experiences"])
def begun(client, db, request):
    item = _Item(client, db, request.param)
    _started(item)
    return item


def test_another_hour_on_the_same_day_keeps_the_guest_and_one_booking(begun):
    begun.edit(event_time="23:59")
    assert _standing(begun) == ["registered"]
    assert begun.rows() == ["counted"]


def test_a_guest_who_cancels_and_comes_back_the_same_day_is_one_booking(begun):
    begun.edit(event_time="23:59")
    begun.customer_cancels()
    begun.item.status = "approved"
    begun.db.commit()
    begun.sign_up(DANA.upper())
    begun.sign_up("noa@example.com")
    assert begun.rows() == ["counted", "counted"]  # Dana once, and Noa


def test_the_guest_is_told_of_the_corrected_hour(begun, monkeypatch):
    told = []
    monkeypatch.setattr(
        booking_cancellations,
        "send_registrant_moved",
        lambda email, *a, **kw: told.append(email),
    )
    begun.edit(event_time="23:59")
    assert told == [DANA]


@pytest.mark.parametrize("way", ["delete", "hide", "customer_cancels"])
def test_a_corrected_hour_and_then_another_day_moves_the_booking(begun, way):
    begun.edit(event_time="23:59")
    begun.move_to(14)
    assert begun.rows() == ["counted"]
    getattr(begun, way)()
    assert begun.rows() == ["voided"]


@pytest.mark.parametrize("way", ["delete", "customer_cancels"])
def test_who_came_back_is_counted_for_the_new_day_until_it_is_off(begun, way):
    """The row passes to the new sign-up, so it moves and comes off with it."""
    begun.edit(event_time="23:59")
    begun.customer_cancels()
    begun.item.status = "approved"
    begun.db.commit()
    begun.sign_up(DANA)
    begun.move_to(14)
    assert begun.rows() == ["counted"]
    begun.db.query(Registration).filter_by(status="cancelled").delete()
    begun.db.commit()
    getattr(begun, way)()
    assert begun.rows() == ["voided"]


def test_a_guest_who_cancelled_while_it_was_on_is_not_charged_for_the_new_day(
    client, db
):
    event = _Item(client, db, "events")
    _started(event, end=time(23, 59))
    event.customer_cancels()
    assert event.rows() == ["counted"]
    event.move_to(14)
    assert event.rows() == ["voided"]
    event.sign_up(DANA)
    assert sorted(event.rows()) == ["counted", "voided"]
    event.delete()
    assert event.rows() == ["voided", "voided"]


@pytest.fixture
def moved_while_on(client, db):
    event = _Item(client, db, "events")
    _started(event, end=time(23, 59))
    assert is_under_way(event.item)
    event.move_to(14)
    return event


@pytest.mark.parametrize("way", ["delete", "hide", "customer_cancels"])
def test_an_event_moved_while_it_is_on_takes_its_bookings_along(moved_while_on, way):
    """Its guests are told of the new day, so the booking is for that day."""
    [row] = moved_while_on.db.query(BillableEvent).all()
    assert (row.item_date, row.held_at) == (_day(14), None)
    getattr(moved_while_on, way)()
    assert moved_while_on.rows() == ["voided"]


def test_a_guest_who_cancels_the_new_day_and_comes_back_pays_once(moved_while_on):
    moved_while_on.customer_cancels()
    moved_while_on.sign_up(DANA)
    assert sorted(moved_while_on.rows()) == ["counted", "voided"]


def test_a_new_day_for_an_event_that_is_over_is_a_second_booking(client, db):
    event = _Item(client, db, "events")
    event.took_place_yesterday()
    event.move_to(14)
    event.sign_up(DANA)
    assert event.rows() == ["counted", "counted"]


def test_a_workshop_whose_dates_are_over_keeps_who_signed_up_after_them(client, db):
    """Noa signed up between two rounds. The workshop then gets one new date."""
    shop = _Item(client, db, "experiences")
    shop.item.is_recurring = True
    shop.item.sessions = [
        {"date": _day(-2).isoformat(), "time": "10:00", "participants_count": 0}
    ]
    shop.took_place_yesterday()
    shop.sign_up(DANA.replace("dana", "noa"))
    shop.edit(is_recurring=False, event_date=_day(14).isoformat())
    noa = db.query(Registration.status).filter_by(email="noa@example.com").scalar()
    assert noa == "registered"
    shop.delete()
    assert shop.rows() == ["counted", "voided"]


@pytest.mark.parametrize("way", ["delete", "hide", "customer_cancels"])
def test_a_workshop_that_began_and_then_got_dates_stays_counted(client, db, way):
    shop = _Item(client, db, "experiences")
    _started(shop)
    day = _day(7).isoformat()
    dates = [{"date": day, "time": "10:00"}]
    shop.edit(is_recurring=True, event_date=day, event_time="10:00", sessions=dates)
    assert db.query(Registration.session_date).scalar() == _day(7)
    getattr(shop, way)()
    assert shop.rows() == ["counted"]


@pytest.mark.parametrize(("pickup", "left"), [(9, "voided"), (-9, "counted")])
def test_a_group_of_a_business_taken_off_is_paid_only_if_it_was_handed(
    db, pickup, left
):
    producer, _ = _business(db)
    group = _group(db, producer, status="funded", min_participants=1)
    _join(db, group, "buyer21@example.com")
    group.pickup_ends_at = utc_now() + timedelta(days=pickup)
    db.commit()
    billing_ledger.record_group_buy_fulfilled(db, group, group.commits)
    cancel_live_group_buys(db, producer, BackgroundTasks())
    db.commit()
    assert db.query(GroupBuyCommit).count() == 1
    assert [status for (status,) in db.query(BillableEvent.status)] == [left]
