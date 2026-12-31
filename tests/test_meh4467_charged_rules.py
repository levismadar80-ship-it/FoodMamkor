"""MEH-4467: the rules a charge is built from: prices, tracks, details, links.

Each test here fails on a planted fault (mutmut) that every other billing test
let through. The rules: a day at the edge of a month or a track is counted
once, a notice and an approval are read of this business only (and locked while
one is written), and the receipt details stay for as long as the law asks.
"""

from datetime import date, datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import event

from app import pricing
from app.models.billing import BusinessBilling
from app.models.billing_accounts import (
    BillingNotice,
    BillingReceipt,
    BillingReceiptDetails,
    BillingStateChange,
    BillingTrack,
)
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.services import (
    billing_provider,
    billing_receipt_details,
    billing_statement,
    billing_track,
)
from app.services.billing_payments import PaymentRefused
from app.services.billing_statement import Subscription, monthly_statement
from app.services.billing_summary import Month
from conftest import make_producer, make_user
from test_meh3180_left_open import details
from test_meh3180_monthly_statement import (  # noqa: F401 — fixtures
    il,
    paid,
    plain_account,
    version_2,
)
from test_meh3180_monthly_summary import clock, mail, owner, switched_on  # noqa: F401
from test_meh3180_only_this_booking import approved
from test_meh3180_payment_link import bill, company, tell  # noqa: F401 — fixtures
from test_meh3180_receipt_details import _statement
from test_meh3180_running_account import close_march, days, open_bills  # noqa: F401

FEBRUARY, MARCH, APRIL = Month(2027, 2), Month(2027, 3), Month(2027, 4)


# ---------- a subscription next to the launch joiner's months ----------


@pytest.mark.parametrize(
    "sub",
    [
        Subscription("monthly", date(2027, 2, 10), ends_before=date(2027, 3, 1)),
        Subscription("monthly", date(2027, 4, 1)),
    ],
    ids=["ended as the month began", "starts as the next one does"],
)
def test_a_subscription_beside_the_joiners_month_is_no_overlap(sub):
    account = plain_account(
        billed_from=date(2027, 2, 1), joiner_months_used=0, subscriptions=[sub]
    )
    assert account.has_joiner_rates()
    billing_statement._refuse_double_payment(account, MARCH)


# ---------- one month's bookings ----------


def test_the_first_moment_belongs_to_the_month_and_the_last_does_not():
    first, next_one = paid(il(2027, 3, 1, 0), 700), paid(il(2027, 4, 1, 0), 900)
    counted = billing_statement.counted_fees(MARCH, [next_one, first], plain_account())
    assert [b for b, _ in counted] == [first]


def test_a_day_that_was_never_approved_pays_nothing():
    account = plain_account(approved=[(date(2027, 3, 20), None)])
    booked = paid(il(2027, 3, 10), 700)
    assert billing_statement.booking_commission(account, booked) == 0


def test_an_approval_that_starts_after_the_month_has_no_day_in_it():
    assert not plain_account(approved=[(date(2027, 4, 1), None)]).has_counted_day(MARCH)


def test_a_workshop_for_three_is_one_booking():
    from dataclasses import replace

    booked = replace(paid(il(2027, 3, 10), 700), quantity=3)
    told = monthly_statement(MARCH, [booked], plain_account())
    assert (told.month, told.bookings) == ("2027-03", 1)


def test_a_monthly_subscriber_pays_by_the_list_it_was_told_of(version_2):  # noqa: F811
    sub = Subscription("monthly", date(2027, 1, 10))
    account = plain_account(subscriptions=[sub], told=[(2, date(2027, 3, 15))])
    assert account.price_list(APRIL).version == 2
    booked = paid(il(2027, 4, 10), 1000, version=2)
    assert billing_statement.booking_commission(account, booked) == 2500  # 2.5%
    # And one that was not told of it stays on the old fee.
    held = plain_account(subscriptions=[sub], told=[(1, date(2027, 1, 1))])
    fee = pricing.PRICE_LISTS[1].subscription_monthly_agorot
    assert monthly_statement(APRIL, [], held).subscription_fee_agorot == fee


def test_a_cancel_counts_the_months_that_were_used():
    start, cancelled = date(2027, 1, 10), date(2027, 4, 1)
    assert billing_statement.cancel_yearly(start, cancelled, 12000) == (
        date(2027, 4, 10),
        9000,
    )
    assert billing_statement.monthly_end_after_cancel(start, cancelled) == date(
        2027, 4, 10
    )


# ---------- notices and tracks of one business ----------


TODAY = date(2027, 3, 1)


@pytest.fixture
def two(db, monkeypatch):
    monkeypatch.setattr(billing_track, "israel_today", lambda: TODAY)
    ours, theirs = make_producer(db, name="משק א"), make_producer(db, name="משק ב")
    db.commit()
    return ours, theirs


def notice(db, producer, ends_on, kind="start", version=2):
    row = BillingNotice(
        producer_id=producer.id,
        kind=kind,
        price_list_version=version,
        sent_at=ends_on and datetime(2026, 12, 30, tzinfo=timezone.utc),
        ends_on=ends_on,
    )
    db.add(row)
    db.commit()
    return row


def test_notices_are_read_of_this_business_and_of_the_right_kind(db, two):
    ours, theirs = two
    mine = notice(db, ours, date(2027, 3, 5))
    notice(db, ours, date(2027, 3, 20), kind="unpaid", version=1)
    notice(db, ours, None, kind="joiner_end")  # written, not sent yet
    notice(db, theirs, date(2027, 3, 25))
    assert billing_track.last_notice(db, ours.id).id == mine.id
    assert billing_track.open_notice(db, ours.id).id == mine.id
    told = [(2, date(2027, 3, 6))]
    assert billing_track.lists_told(db, ours.id) == told
    assert billing_track.every_list_told(db)[ours.id] == told


def test_a_neighbours_approval_is_not_this_businesss(db, two):
    ours, theirs = two
    approved(db, theirs, date(2027, 1, 1))
    assert billing_track.running_track(db, ours.id) is None
    assert billing_track.approved_on(db, ours.id, TODAY) is False
    assert billing_track.approved_on(db, theirs.id, TODAY) is True


def test_the_track_chosen_is_named(db, two):
    ours, _ = two
    row = notice(db, ours, date(2027, 3, 5))
    approved(db, ours, date(2027, 3, 6))
    assert billing_track.chosen_for(db, row) == "commission"


def test_a_track_that_starts_on_the_day_is_not_closed_before_it(db, two):
    ours, _ = two
    approved(db, ours, TODAY)
    billing_track._close_track(db, ours.id, TODAY)
    assert db.query(BillingTrack).one().ends_before is None


@pytest.mark.parametrize(
    ("approves", "state", "reason"),
    [(True, "active", "track_chosen"), (False, "page_only", "notice_ended")],
)
def test_the_end_of_a_notice_is_written_with_its_reason(  # noqa: PLR0913
    db, two, approves, state, reason
):
    ours, theirs = two
    row = notice(db, ours, date(2027, 2, 27))
    db.add(BusinessBilling(producer_id=ours.id, state="notice"))
    db.add(BusinessBilling(producer_id=theirs.id, state="active"))
    db.commit()
    if approves:
        approved(db, ours, date(2027, 2, 28))
    assert billing_track.end_notice(db, row, ours) is approves
    db.commit()
    now = db.get(BusinessBilling, ours.id)
    assert (now.state, now.price_list_version) == (state, 2)
    change = db.query(BillingStateChange).one()
    assert (change.from_state, change.to_state, change.reason) == (
        "notice",
        state,
        reason,
    )


def test_a_late_approval_is_by_the_list_the_business_was_told_of(db, two, monkeypatch):
    ours, _ = two
    monkeypatch.setattr(pricing, "price_list_on", lambda day: pricing.PRICE_LISTS[1])
    monkeypatch.setattr(pricing, "SUBSCRIPTION_BLOCKERS", ("x",))
    user = make_user(db, role="producer", email="late@farm.co.il")
    notice(db, ours, date(2027, 2, 27), version=2)
    db.add(BusinessBilling(producer_id=ours.id, state="page_only"))
    db.commit()
    row, new = billing_track.choose_track(db, ours, "commission", 2, user.id)
    db.commit()
    assert (row.price_list_version, row.starts_on, new) == (2, TODAY, True)
    now = db.get(BusinessBilling, ours.id)
    assert (now.state, now.price_list_version) == ("active", 2)
    assert db.query(BillingStateChange).one().reason == "approved_late"


@pytest.fixture
def locks(db):
    """How many reads of the notices waited for whoever writes one."""
    seen = []

    def note(conn, cursor, statement, *_):
        if "FROM billing_notices" in statement:
            seen.append("FOR UPDATE" in statement)

    engine = db.get_bind()
    event.listen(engine, "before_cursor_execute", note)
    yield seen
    event.remove(engine, "before_cursor_execute", note)


def test_a_choice_and_the_end_of_a_notice_lock_it_and_a_look_does_not(
    db, two, locks, monkeypatch
):
    monkeypatch.setattr(pricing, "SUBSCRIPTION_BLOCKERS", ("x",))
    ours, _ = two
    ours_id = ours.id
    user_id = make_user(db, role="producer", email="late@farm.co.il").id
    row = notice(db, ours, date(2027, 2, 27))
    db.add(BusinessBilling(producer_id=ours_id, state="page_only"))
    db.commit()
    _ = (ours.id, row.id)  # read again now, not while counting
    locks.clear()
    billing_track.open_notice(db, ours_id)
    billing_track.last_notice(db, ours_id)
    billing_track.stopped_since(db, ours)
    assert locks == [False] * 3
    locks.clear()
    billing_track.end_notice(db, row, ours)
    assert locks == [True]
    locks.clear()
    billing_track.choose_track(db, ours, "commission", 2, user_id)
    assert locks[:2] == [True, True]


# ---------- the details a receipt is written with ----------


def closed(db, ref, *when):
    row = details(db, None, None, ref=ref)
    row.replaced_at = datetime(*when, tzinfo=timezone.utc)
    db.commit()
    return row


def document(db, ref, day):
    db.add(
        BillingReceipt(
            producer_ref=ref,
            kind="receipt",
            number="1",
            issued_on=day,
            amount_agorot=5000,
            provider="x",
            provider_document_id="1",
            document_url="https://example.com/1",
        )
    )
    db.commit()


def last_used(db, row):
    return billing_receipt_details._last_used(db, row)


def test_details_that_were_replaced_were_last_used_on_that_day(db):
    ref, neighbour = uuid4(), uuid4()
    first, second = closed(db, ref, 2027, 6, 1, 9), closed(db, ref, 2027, 9, 1, 9)
    closed(db, neighbour, 2027, 12, 1, 9)
    document(db, ref, date(2028, 1, 4))
    assert last_used(db, first) == date(2027, 6, 1)
    assert last_used(db, second) == date(2028, 1, 4)  # the newest ones it had
    details(db, None, None, ref=ref)  # and now new ones are open
    assert last_used(db, second) == date(2027, 9, 1)


def test_details_replaced_after_midnight_belong_to_the_day_in_israel(db):
    assert last_used(db, closed(db, uuid4(), 2027, 12, 31, 22, 30)) == date(2028, 1, 1)


def test_two_that_closed_in_one_moment_are_both_kept_the_longer_time(db):
    ref = uuid4()
    pair = [closed(db, ref, 2027, 6, 1, 9) for _ in range(2)]
    document(db, ref, date(2028, 1, 4))
    assert {last_used(db, row) for row in pair} == {date(2028, 1, 4)}


@pytest.mark.parametrize(("total", "kept"), [(0, 0), (1, 1)])
def test_details_stay_only_where_money_was_asked_for(db, two, total, kept):
    ours, theirs = two
    details(db, ours.id, None)
    asked = _statement(ours.id, 100)
    asked.subscription_fee_agorot = asked.total_agorot = total
    db.add(asked)
    db.add(_statement(theirs.id, 4900))
    db.commit()
    billing_receipt_details.forget_unused(db, ours.id)
    db.commit()
    assert db.query(BillingReceiptDetails).count() == kept


# ---------- the payment company ----------


def test_every_old_link_is_closed_and_counted(db, bill, company):  # noqa: F811
    ref = bill.producer_ref
    bill.status, bill.pay_url, bill.provider_ref = "cancelled", "https://a", "L-1"
    bill.provider = "fake"
    db.add(
        BillingPaymentRequest(
            producer_id=ref,
            producer_ref=ref,
            statement_id=bill.statement_id,
            amount_agorot=100,
            charged_through_agorot=bill.charged_through_agorot,
            status="cancelled",
            provider="fake",
            provider_ref="L-2",
            pay_url="https://b",
        )
    )
    db.commit()
    assert billing_provider.close_old_links(db) == 2
    assert sorted(company.closed) == ["L-1", "L-2"]
    assert billing_provider._old_link(db, bill.id) is None
    assert billing_provider.close_old_links(db) == 0


def test_a_payment_is_kept_with_its_number_and_its_bill(
    db,
    bill,  # noqa: F811
    company,  # noqa: F811
    monkeypatch,
):
    read = []
    answer = company.read_payment
    monkeypatch.setattr(
        company,
        "read_payment",
        lambda body, headers: (read.append(body), answer(body, headers))[1],
    )
    assert tell(db, company, bill, bill.amount_agorot, reference="T-77")
    entry = db.query(BillingAccountEntry).filter_by(kind="payment").one()
    assert (entry.source, entry.request_id) == ("fake:T-77", bill.id)
    assert read == [b"{}"]


def test_a_payment_by_an_old_link_is_kept_with_the_bill_it_was_for(
    db,
    bill,  # noqa: F811
    company,  # noqa: F811
):
    """A part payment opened a bill of what is left; then the old link is paid."""
    assert tell(db, company, bill, 1000, reference="T-1")
    assert bill.status == "cancelled"
    assert tell(db, company, bill, 500, reference="T-2")
    paid = db.query(BillingAccountEntry).filter_by(kind="payment")
    assert {(row.source, row.request_id) for row in paid} == {
        ("fake:T-1", bill.id),
        ("fake:T-2", bill.id),
    }


def test_a_bill_nobody_opened_is_refused_by_name(db, bill, company):  # noqa: F811
    with pytest.raises(PaymentRefused) as caught:
        tell(db, company, SimpleNamespace(id=uuid4()), 500)
    assert caught.value.code == "billing_payment_other_bill"
