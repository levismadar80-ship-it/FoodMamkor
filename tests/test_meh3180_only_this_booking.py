"""MEH-3180: a change to one booking, day or business leaves the ones beside it.

Each test puts a neighbour next to the row that changes: another item, another
day, another business, another month. They hold the filters of
services/billing_ledger.py, capabilities.py and billing_summary.py, which every
test with a single row passes without.
"""

from dataclasses import replace
from datetime import date, datetime, time, timedelta, timezone
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingNotice,
    BillingStatement,
    BillingTrack,
)
from app.models.models import Registration
from app.services import billing_ledger, billing_summary, billing_track, capabilities
from app.services.billing_summary import Month
from conftest import make_producer
from test_meh2763_registrations import _event, _experience, _owner

TODAY = date(2027, 4, 11)
NOW = datetime(2027, 4, 11, 9, tzinfo=timezone.utc)
KIND = "event_registration"
WORKSHOP = "experience_registration"


@pytest.fixture(autouse=True)
def _clock(monkeypatch):
    monkeypatch.setattr(billing_ledger, "utc_now", lambda: NOW)
    for module in (billing_ledger, billing_track, capabilities):
        monkeypatch.setattr(module, "israel_today", lambda: TODAY)


@pytest.fixture
def ours(db):
    producer = make_producer(db, name="משק הדגן")
    db.commit()
    return producer


@pytest.fixture
def theirs(db):
    producer = make_producer(db, name="משק אחר")
    db.commit()
    return producer


def row(db, producer, day=TODAY, **over):
    values = {
        "producer_id": producer.id,
        "kind": KIND,
        "source_id": uuid4(),
        "occurred_at": datetime(2027, 4, 5, 9, tzinfo=timezone.utc),
        "base_amount_agorot": 20000,
        "fee_agorot": 1000,
        "price_list_version": 2,
        "status": "counted",
        "item_date": day,
    }
    event = BillableEvent(**(values | over))
    db.add(event)
    db.commit()
    return event


def month_of(db, producer, month, status):
    statement = BillingStatement(
        producer_id=producer.id,
        month=month,
        status=status,
        price_list_version=2,
        bookings=1,
        value_agorot=20000,
        threshold_agorot=0,
        commission_agorot=1000,
        subscription_fee_agorot=0,
        adjustment_agorot=0,
        total_agorot=1000,
        dispute_until=None if status == "draft" else date(2027, 4, 20),
        sent_at=None if status == "draft" else NOW,
    )
    db.add(statement)
    db.commit()
    return statement


def signup(db, **over):
    values = {
        "name": "דנה",
        "phone": "0527654321",
        "email": f"{uuid4().hex}@example.com",
        "cancel_token": uuid4().hex,
    }
    found = Registration(**(values | over))
    db.add(found)
    db.commit()
    return found


def after(db, event):
    db.expire_all()
    return db.get(BillableEvent, event.id)


def _cheap(prices):
    return replace(prices, paid_booking_percent=1, rescue_bag_fee_agorot=7)


# ---------- a new day for an item ----------


@pytest.fixture
def beside(db):
    """A workshop with counted sign-ups that differ in one thing each."""
    owner = _owner(db)
    item = _experience(db, owner)
    item.event_date = TODAY + timedelta(days=9)
    other = _experience(db, owner)
    producer = SimpleNamespace(id=owner.producer_id)

    def add(event=item, day=TODAY, session=None, **over):
        found = signup(db, experience_id=event.id, session_date=session)
        return row(db, producer, day, source_id=found.id, kind=WORKSHOP, **over)

    return SimpleNamespace(
        item=item,
        this=add(),
        other_item=add(event=other),
        own_day=add(session=TODAY),
        other_day=add(day=TODAY - timedelta(days=3)),
        ahead=add(day=TODAY + timedelta(days=2)),
        held=add(held_at=NOW - timedelta(days=5)),
    )


def test_a_new_day_moves_only_the_signups_of_that_day_and_item(db, beside):
    billing_ledger.item_moved(db, beside.item, kind=WORKSHOP, was=TODAY)
    db.commit()
    assert after(db, beside.this).item_date == beside.item.event_date
    for stays in (beside.other_item, beside.own_day):
        assert after(db, stays).item_date == TODAY
    assert after(db, beside.other_day).item_date == TODAY - timedelta(days=3)


def test_an_item_that_started_holds_only_its_own_signups_till_today(db, beside):
    billing_ledger.item_held(db, beside.item, kind=WORKSHOP)
    db.commit()
    assert after(db, beside.this).held_at == NOW
    assert after(db, beside.other_day).held_at == NOW
    for stays in (beside.other_item, beside.own_day, beside.ahead):
        assert after(db, stays).held_at is None
    assert after(db, beside.held).held_at == NOW - timedelta(days=5)


# ---------- a sign-up for today, and one with no day written ----------


def test_a_signup_for_later_today_can_be_called_off(db, ours):
    event = row(db, ours)
    billing_ledger.void(db, kind=KIND, source_id=event.source_id, item_date=TODAY)
    assert after(db, event).status == "voided"


def test_deleting_an_event_of_later_today_takes_its_signups_off(db, monkeypatch):
    monkeypatch.setattr(billing_ledger, "has_started", lambda day, at: False)
    owner = _owner(db)
    item = _event(db, owner, price=200)
    item.event_date = TODAY
    found = signup(db, event_id=item.id)
    event = row(db, SimpleNamespace(id=owner.producer_id), source_id=found.id)
    billing_ledger.void_item_registrations(db, item, kind=KIND)
    assert after(db, event).status == "voided"


def test_deleting_an_item_reads_the_hour_of_a_signup_of_its_own_day(db, monkeypatch):
    noon = time(12)
    monkeypatch.setattr(
        billing_ledger, "has_started", lambda day, at: at is not None and at < noon
    )
    owner = _owner(db)
    item = _experience(db, owner)
    producer = SimpleNamespace(id=owner.producer_id)
    kept = {}
    for hour in (9, 18):
        found = signup(
            db, experience_id=item.id, session_date=TODAY, session_time=time(hour)
        )
        kept[hour] = row(db, producer, source_id=found.id, kind=WORKSHOP)
    billing_ledger.void_item_registrations(db, item, kind=WORKSHOP)
    assert [after(db, kept[hour]).status for hour in (9, 18)] == ["counted", "voided"]


def test_a_signup_is_written_to_the_day_it_is_for(db):
    session = TODAY + timedelta(days=4)
    own = SimpleNamespace(session_date=session)
    assert billing_ledger._signup_date(own, None) == session


def test_a_signup_after_the_hour_has_no_day_written(monkeypatch):
    monkeypatch.setattr(billing_ledger, "has_started", lambda day, at: at == time(9))
    item = SimpleNamespace(event_date=TODAY, event_time=time(9))
    assert billing_ledger._signup_date(SimpleNamespace(session_date=None), item) is None


@pytest.mark.parametrize(
    ("whose", "month", "day", "status"),
    [
        ("ours", date(2027, 4, 1), None, "counted"),  # its own closed month
        ("theirs", date(2027, 4, 1), None, "voided"),
        ("ours", date(2027, 3, 1), None, "voided"),
        ("ours", date(2027, 4, 1), date(2027, 5, 2), "voided"),  # has a day ahead
    ],
)
def test_only_the_businesss_own_closed_month_keeps_a_signup_with_no_day(  # noqa: PLR0913
    db, ours, theirs, whose, month, day, status
):
    event = row(db, ours, day)
    month_of(db, {"ours": ours, "theirs": theirs}[whose], month, "due")
    billing_ledger.void(db, kind=KIND, source_id=event.source_id, item_date=day)
    assert after(db, event).status == status


# ---------- a booking taken back, and counted again ----------


def test_only_the_order_that_was_not_collected_is_taken_back(db, ours):
    neighbour = row(db, ours, None, kind="product_order")
    event = row(db, ours, None, kind="product_order")
    before = NOW - timedelta(days=2)
    gone = row(db, ours, None, kind="product_order", status="voided", voided_at=before)
    for taken in (event, gone):
        billing_ledger.take_back(db, "product_order", taken.source_id)
    assert after(db, event).status == "voided"
    assert after(db, neighbour).status == "counted"
    assert after(db, gone).voided_at == before


@pytest.mark.parametrize(
    ("whose", "month", "at", "status"),
    [
        ("ours", date(2027, 4, 1), datetime(2027, 4, 5, 9), "counted"),
        ("theirs", date(2027, 4, 1), datetime(2027, 4, 5, 9), "voided"),
        ("ours", date(2027, 3, 1), datetime(2027, 4, 5, 9), "voided"),
        # 1:30 at night on 1 April in Israel is still March in UTC.
        ("ours", date(2027, 4, 1), datetime(2027, 3, 31, 22, 30), "counted"),
    ],
)
def test_only_the_businesss_own_closed_month_keeps_a_booking(  # noqa: PLR0913
    db, ours, theirs, whose, month, at, status
):
    event = row(
        db,
        ours,
        None,
        kind="product_order",
        occurred_at=at.replace(tzinfo=timezone.utc),
    )
    month_of(db, {"ours": ours, "theirs": theirs}[whose], month, "due")
    billing_ledger.take_back(db, "product_order", event.source_id)
    assert after(db, event).status == status


def booking(producer, source_id, **over):
    values = {
        "producer_id": producer.id,
        "kind": "product_order",
        "source_id": source_id,
        "quantity": 1,
        "base_amount_agorot": 20000,
    }
    return billing_ledger._Booking(**(values | over))


def voided(db, producer, **over):
    values = {"kind": "product_order", "status": "voided", "voided_at": NOW}
    return row(db, producer, None, **(values | over))


def test_only_the_order_that_was_handed_after_all_is_counted_again(db, ours):
    # The neighbour comes first by its id and by its age.
    neighbour = voided(db, ours, source_id=UUID(int=1))
    event = voided(db, ours)
    billing_ledger._record(db, booking(ours, event.source_id))
    assert after(db, event).status == "counted"
    assert after(db, neighbour).status == "voided"


def test_a_signup_that_was_cancelled_is_never_counted_again(db, ours):
    event = voided(db, ours, kind=KIND)
    billing_ledger._record(db, booking(ours, event.source_id, kind=KIND))
    assert after(db, event).status == "voided"


@pytest.mark.parametrize(
    ("whose", "kind", "status", "again"),
    [
        ("this", "dispute", "open", "voided"),
        ("this", "objection", "open", "voided"),
        ("this", "dispute", "rejected", "counted"),
        ("this", "refund", "accepted", "counted"),
        ("neighbour", "dispute", "accepted", "counted"),
    ],
)
def test_only_a_standing_report_on_this_order_keeps_it_off(  # noqa: PLR0913
    db, ours, whose, kind, status, again
):
    rows = {"this": voided(db, ours), "neighbour": voided(db, ours)}
    statement = month_of(db, ours, date(2027, 4, 1), "sent")
    db.add(
        BillingAdjustment(
            producer_id=ours.id,
            statement_id=statement.id,
            kind=kind,
            status=status,
            billable_event_id=rows[whose].id,
            reason="לא נאסף",
            answered_at=None if status == "open" else NOW,
        )
    )
    db.commit()
    billing_ledger._record(db, booking(ours, rows["this"].source_id))
    assert after(db, rows["this"]).status == again


@pytest.mark.parametrize("kind", ["product_order", "rescue_bag"])
def test_a_business_told_of_an_older_list_pays_by_it(db, ours, monkeypatch, kind):
    """Counted for the first time, and counted again: by its own list."""
    asked = []

    def told(_db, producer_id, day):
        asked.append((producer_id, day))
        return pricing.PRICE_LISTS[1]

    monkeypatch.setattr(billing_track, "price_list_for", told)
    monkeypatch.setitem(pricing.PRICE_LISTS, 1, _cheap(pricing.PRICE_LISTS[1]))
    event = voided(db, ours)
    source = event.source_id if kind == "product_order" else uuid4()
    billing_ledger._record(db, booking(ours, source, kind=kind, quantity=2))
    [counted] = db.query(BillableEvent).filter_by(status="counted").populate_existing()
    assert counted.fee_agorot == {"product_order": 200, "rescue_bag": 14}[kind]
    assert asked == [(ours.id, TODAY)]


def test_an_order_sent_after_midnight_belongs_to_the_day_in_israel(db, ours):
    """23:30 UTC is already the first day of the approved track."""
    db.add(
        BillingTrack(
            producer_id=ours.id,
            track="commission",
            starts_on=date(2027, 4, 9),
            price_list_version=2,
            chosen_by="owner",
        )
    )
    db.commit()
    sent = datetime(2027, 4, 8, 22, 30, tzinfo=timezone.utc)
    billing_ledger._record(db, booking(ours, uuid4(), placed_at=sent))
    [counted] = db.query(BillableEvent)
    assert counted.occurred_at == NOW


# ---------- whose orders stop ----------


ENDED = TODAY - timedelta(days=1)


def noticed(db, producer, *, kind="start", state="notice"):
    db.add(BusinessBilling(producer_id=producer.id, state=state))
    db.add(
        BillingNotice(
            producer_id=producer.id,
            kind=kind,
            price_list_version=2,
            sent_at=NOW - timedelta(days=61),
            ends_on=ENDED,
        )
    )
    db.commit()


def approved(db, producer, starts_on, ends_before=None):
    db.add(
        BillingTrack(
            producer_id=producer.id,
            track="commission",
            starts_on=starts_on,
            ends_before=ends_before,
            price_list_version=2,
            chosen_by="owner",
        )
    )
    db.commit()


@pytest.fixture
def charging(monkeypatch):
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")


def test_orders_stop_only_without_an_approval_that_still_holds(
    db, ours, theirs, charging
):
    noticed(db, ours)
    approved(db, theirs, TODAY)  # somebody else's approval
    assert capabilities.orders_stopped(db, ours.id)
    approved(db, ours, ENDED)  # it runs till the notice ends, not after it
    assert capabilities.orders_stopped(db, ours.id)


def test_an_approval_that_was_closed_does_not_hold(db, ours, charging):
    noticed(db, ours)
    approved(db, ours, TODAY, ends_before=TODAY)
    assert capabilities.orders_stopped(db, ours.id)


@pytest.mark.parametrize(
    ("kind", "state"), [("price_change", "active"), ("start", "launch")]
)
def test_another_notice_or_a_business_still_in_launch_stops_nothing(
    db, ours, charging, kind, state
):
    noticed(db, ours, kind=kind, state=state)
    assert not capabilities.orders_stopped(db, ours.id)


def test_a_neighbour_that_did_not_approve_does_not_ask_this_one_to(
    db, ours, theirs, charging
):
    noticed(db, theirs)
    assert capabilities._waits_for_approval(db, theirs.id)
    assert not capabilities._waits_for_approval(db, ours.id)


# ---------- the admin's month, by the amount each business was told of ----------


def test_every_count_uses_the_threshold_the_business_was_told_of(db, ours, monkeypatch):
    """The list of today is free up to 1,000 ₪, and this business was told of
    500 ₪: with 800 ₪ a month it is over, in every place that says so."""
    told = pricing.PRICE_LISTS[2]
    real = pricing.price_list_told
    monkeypatch.setattr(billing_track, "every_list_told", lambda _db: {ours.id: (2,)})
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))

    def by_told(versions, day):
        if tuple(versions) == (2,):
            return told
        return replace(real(versions, day), threshold_paid_bookings_agorot=100_000)

    monkeypatch.setattr(pricing, "price_list_told", by_told)
    over = told.threshold_paid_bookings_agorot + 30_000
    for month in (3, 4):
        row(
            db,
            ours,
            None,
            base_amount_agorot=over,
            fee_agorot=over * 5 // 100,
            occurred_at=datetime(2027, month, 5, 9, tzinfo=timezone.utc),
        )
    view = billing_summary.overview(db, Month(2027, 4))
    [line] = view["rows"]
    assert line["months_over_in_a_row"] == 2
    assert line["would_pay_agorot"] == view["expected_commission_agorot"] == 1500
    assert [m["businesses_over_threshold"] for m in view["history"][:2]] == [1, 1]
    assert view["year"] == billing_summary.year_to_date(
        db, Month(2027, 4), {ours.id: (2,)}
    )
    assert view["year"] != billing_summary.year_to_date(db, Month(2027, 4), {})
    assert (view["notices_open"], view["payments_open"]) == (False, False)


# ---------- the first agorot of a month ----------


@pytest.mark.parametrize(
    ("rows", "threshold", "due"),
    [
        # One agora short of the free amount: the bag is still free.
        ([("product_order", 1, 999, 50), ("rescue_bag", 1, 500, 70)], 1000, [0, 0]),
        ([("product_order", 1, 1000, 50), ("rescue_bag", 1, 500, 70)], 1000, [0, 70]),
        ([("product_order", 1, 10, 10)], 1000, [0]),
        ([("product_order", 1, 1, 3)], 0, [3]),
        ([("rescue_bag", 2, 500, 70)], 0, [70]),
    ],
)
def test_the_free_amount_to_the_agora(rows, threshold, due):
    fees = pricing.fees_above_threshold(rows, threshold)
    assert fees == due
    assert all(type(fee) is int for fee in fees)


def test_a_bag_pays_by_the_list_it_was_given():
    assert pricing.rescue_bag_fee_agorot(2, _cheap(pricing.PRICE_LISTS[2])) == 14
