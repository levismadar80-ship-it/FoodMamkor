"""MEH-3180: the running account of a business, its bills and its payments.

What a business owes is the sum of its rows: a charge when a month closes, a
credit when money comes off after that, a payment the admin wrote down. Each
test is a way to ask for money twice, to lose money that arrived, or to call a
bill paid when it is not.
"""

from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy.exc import IntegrityError

from app import pricing
from app.models.billing_accounts import BillingAdjustment
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.models.models import Producer
from app.services import (
    billing_account,
    billing_month,
    billing_payments,
    billing_report,
)
from app.services.billing_payments import Payment, PaymentRefused
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    BILLED_FROM,
    admin,
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    sent,
    statement,
    switched_on,
)

CLOSED_ON = date(2027, 4, 16)
APRIL = date(2027, 4, 1)


@pytest.fixture
def days(monkeypatch, clock):  # noqa: F811
    """The summary's clock, and the account's with it."""

    def set_to(day):
        clock(day)
        at = datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc)
        for module in (billing_account, billing_payments):
            monkeypatch.setattr(module, "israel_today", lambda: day)
        monkeypatch.setattr(billing_payments, "utc_now", lambda: at)

    return set_to


@pytest.fixture
def open_bills(monkeypatch, switched_on, days):  # noqa: F811
    monkeypatch.setattr(pricing, "PAYMENT_REQUESTS_OPEN", True)
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    return days


def entries(db, owner):  # noqa: F811
    db.expire_all()
    return [
        (e.kind, e.amount_agorot)
        for e in db.query(BillingAccountEntry)
        .filter_by(producer_ref=owner.producer_id)
        .order_by(BillingAccountEntry.created_at)
    ]


def owes(db, owner):  # noqa: F811
    return billing_account.balance(db, owner.producer_id)


def bills(db, owner):  # noqa: F811
    db.expire_all()
    return [
        (b.status, b.amount_agorot)
        for b in db.query(BillingPaymentRequest)
        .filter_by(producer_ref=owner.producer_id)
        .order_by(BillingPaymentRequest.created_at)
    ]


def close_march(db, owner, days, shekels=1500):  # noqa: F811
    """One booking in March, told on 1/4 and closed on 16/4."""
    row = book(db, owner, shekels)
    days(APRIL)
    run()
    days(CLOSED_ON)
    run()
    return row


def pay(db, owner, agorot, reference="1", way="transfer", **more):  # noqa: F811
    more.setdefault("paid_on", billing_payments.israel_today())
    row, new = billing_payments.record_payment(
        db, owner.producer_id, Payment(agorot, way=way, reference=reference, **more)
    )
    db.commit()
    return row, new


def refused(call):
    with pytest.raises(PaymentRefused) as caught:
        call()
    return caught.value.code


def cancel(db, event, day):
    event.status = "voided"
    event.voided_at = datetime(day.year, day.month, day.day, 9, tzinfo=timezone.utc)
    db.commit()


# ---------- the charge ----------


def test_the_shipped_switches_are_off():
    assert pricing.PAYMENT_REQUESTS_OPEN is False
    assert pricing.DEBT_STOPS_ORDERS is False


def test_a_month_is_charged_once_when_it_closes(db, owner, switched_on, days):  # noqa: F811
    book(db, owner, 1500)
    days(APRIL)
    run()
    assert entries(db, owner) == []  # told, not charged
    days(CLOSED_ON)
    run()
    run()
    assert entries(db, owner) == [("charge", 5000)]
    assert bills(db, owner) == []  # the payment switch is off


def test_a_small_month_waits_and_joins_the_next(db, owner, open_bills):  # noqa: F811
    """§4 «small»: 15 ₪ is not asked for; with April's 10 ₪ it is one bill."""
    close_march(db, owner, open_bills, 800)
    assert (owes(db, owner), bills(db, owner)) == (1500, [])
    book(db, owner, 700, date(2027, 4, 20))
    open_bills(date(2027, 5, 2))
    run()
    open_bills(date(2027, 5, 17))
    run()
    assert entries(db, owner) == [("charge", 1500), ("charge", 1000)]
    assert bills(db, owner) == [("open", 2500)]


@pytest.mark.parametrize(("shekels", "asked"), [(899, []), (900, [("open", 2000)])])
def test_the_smallest_bill_is_exactly_the_smallest_charge(
    db,
    owner,
    open_bills,
    shekels,
    asked,  # noqa: F811
):
    close_march(db, owner, open_bills, shekels)
    assert bills(db, owner) == asked


# ---------- a booking cancelled after its month closed ----------


def test_a_booking_cancelled_after_the_close_gives_one_credit(
    db,
    owner,
    switched_on,
    days,  # noqa: F811
):
    kept = book(db, owner, 800, hour=8)
    dropped = close_march(db, owner, days, 700)
    assert owes(db, owner) == 5000
    cancel(db, dropped, date(2027, 4, 20))
    days(date(2027, 4, 21))
    run()
    run()
    # 5% of the 300 ₪ above 500 ₪ stay; the 35 ₪ go back.
    assert entries(db, owner) == [("charge", 5000), ("credit", -3500)]
    row = statement(db, owner)
    assert (row.status, row.total_agorot) == ("due", 5000)  # it keeps what it said
    cancel(db, kept, date(2027, 4, 22))
    run()
    assert owes(db, owner) == 0


def test_a_cancelled_booking_never_gives_back_more_than_was_charged(
    db,
    owner,
    switched_on,
    days,  # noqa: F811
):
    event = close_march(db, owner, days)
    billing_report.lower_statement(
        db, statement(db, owner).id, amount=3000, reason="סיכמנו כך", seen_total=5000
    )
    cancel(db, event, date(2027, 4, 20))
    run()
    assert owes(db, owner) == 0


def test_lowering_a_charged_month_lowers_what_is_owed_and_the_bill(
    db,
    owner,
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    billing_report.lower_statement(
        db, statement(db, owner).id, amount=1000, reason="סיכמנו כך", seen_total=5000
    )
    assert owes(db, owner) == 4000
    assert bills(db, owner) == [("cancelled", 5000), ("open", 4000)]


def test_a_credit_goes_on_to_the_next_bills(db, owner, open_bills):  # noqa: F811
    event = close_march(db, owner, open_bills)
    pay(db, owner, 5000)
    cancel(db, event, date(2027, 4, 20))
    run()
    assert owes(db, owner) == -5000
    book(db, owner, 2000, date(2027, 4, 25))
    open_bills(date(2027, 5, 2))
    run()
    open_bills(date(2027, 5, 17))
    run()
    assert owes(db, owner) == 2500  # 75 ₪ less the 50 ₪ in its favour
    assert bills(db, owner) == [("paid", 5000), ("open", 2500)]


# ---------- the bill ----------


def test_one_bill_is_open_at_a_time_and_covers_everything(
    db,
    owner,
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    assert bills(db, owner) == [("open", 5000)]
    run()
    assert bills(db, owner) == [("open", 5000)]
    book(db, owner, 1500, date(2027, 4, 25))
    open_bills(date(2027, 5, 2))
    run()
    open_bills(date(2027, 5, 17))
    run()
    assert bills(db, owner) == [("cancelled", 5000), ("open", 10000)]


def test_the_database_refuses_a_second_open_bill(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    first = billing_payments.open_request(db, owner.producer_id)
    db.add(
        BillingPaymentRequest(
            producer_id=first.producer_id,
            producer_ref=first.producer_ref,
            statement_id=first.statement_id,
            amount_agorot=5000,
            charged_through_agorot=5000,
        )
    )
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_the_days_to_pay_begin_when_the_bill_is_sent(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    bill = billing_payments.open_request(db, owner.producer_id)
    assert (bill.sent_at, bill.due_on) == (None, None)
    open_bills(date(2027, 4, 20))
    billing_payments.mark_sent(db, bill)
    assert pricing.BILL_DUE_DAYS == 14
    assert bill.due_on == date(2027, 5, 4)
    open_bills(date(2027, 4, 25))
    billing_payments.mark_sent(db, bill)
    assert bill.due_on == date(2027, 5, 4)


def test_the_rest_of_a_bill_keeps_its_last_day_and_a_new_month_gets_its_own(
    db,
    owner,
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    billing_payments.mark_sent(db, billing_payments.open_request(db, owner.producer_id))
    db.commit()
    open_bills(date(2027, 4, 28))
    pay(db, owner, 2000)
    rest = billing_payments.open_request(db, owner.producer_id)
    billing_payments.mark_sent(db, rest)
    db.commit()
    assert (rest.amount_agorot, rest.due_on) == (3000, date(2027, 4, 30))
    book(db, owner, 1500, date(2027, 4, 25))
    open_bills(date(2027, 5, 2))
    run()
    open_bills(date(2027, 5, 17))
    run()
    newer = billing_payments.open_request(db, owner.producer_id)
    billing_payments.mark_sent(db, newer)
    assert (newer.amount_agorot, newer.due_on) == (8000, date(2027, 5, 31))


# ---------- the payment ----------


def test_a_payment_of_the_whole_bill_marks_it_paid(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    bill = billing_payments.open_request(db, owner.producer_id)
    row, new = pay(db, owner, 5000)
    assert (new, row.way, row.request_id) == (True, "transfer", bill.id)
    assert (owes(db, owner), bills(db, owner)) == (0, [("paid", 5000)])


@pytest.mark.parametrize("agorot", [4999, 1])
def test_a_payment_that_does_not_match_leaves_the_bill_unpaid(
    db,
    owner,
    open_bills,
    agorot,  # noqa: F811
):
    close_march(db, owner, open_bills)
    pay(db, owner, agorot)
    left = 5000 - agorot
    assert owes(db, owner) == left
    asked = [("open", left)] if left >= 2000 else []  # less waits for next month
    assert bills(db, owner) == [("cancelled", 5000), *asked]


def test_two_part_payments_close_the_bill(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    pay(db, owner, 2000, "1")
    pay(db, owner, 3000, "2")
    assert owes(db, owner) == 0
    assert bills(db, owner) == [("cancelled", 5000), ("paid", 3000)]


def test_the_same_payment_written_twice_is_one(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    first, _ = pay(db, owner, 5000)
    again, new = pay(db, owner, 5000)
    assert (again.id, new) == (first.id, False)
    assert owes(db, owner) == 0


def test_a_real_double_payment_waits_for_the_next_bills(
    db,
    owner,
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    pay(db, owner, 5000, "1")
    pay(db, owner, 5000, "2")
    assert (owes(db, owner), bills(db, owner)) == (-5000, [("paid", 5000)])


def test_one_reference_cannot_carry_another_sum_or_another_business(
    db,
    owner,
    open_bills,  # noqa: F811
):
    other = billed(db, "גבינות הנחל", "other@farm.co.il")
    book(db, other, 1500)
    close_march(db, owner, open_bills)
    pay(db, owner, 2000)
    used = "billing_payment_reference_used"
    assert refused(lambda: pay(db, owner, 3000)) == used
    assert refused(lambda: pay(db, other, 2000)) == used
    db.rollback()
    assert (owes(db, owner), owes(db, other)) == (3000, 5000)


def test_a_payment_for_another_business_s_bill_is_refused(
    db,
    owner,
    open_bills,  # noqa: F811
):
    other = billed(db, "גבינות הנחל", "other@farm.co.il")
    book(db, other, 1500)
    close_march(db, owner, open_bills)
    theirs = billing_payments.open_request(db, other.producer_id).id
    wrong = refused(lambda: pay(db, owner, 5000, request_id=theirs))
    assert wrong == "billing_payment_other_bill"
    db.rollback()
    assert bills(db, other) == [("open", 5000)]


def test_what_cannot_be_written_down(db, owner, open_bills, monkeypatch):  # noqa: F811
    nothing = refused(lambda: pay(db, owner, 5000))
    assert nothing == "billing_payment_nothing_charged"
    close_march(db, owner, open_bills)
    later = refused(lambda: pay(db, owner, 1, paid_on=CLOSED_ON + timedelta(days=1)))
    assert later == "billing_payment_future"
    row, _ = pay(db, owner, 5000)
    monkeypatch.setattr(pricing, "PAYMENT_REQUESTS_OPEN", False)
    assert refused(lambda: pay(db, owner, 1, "2")) == "billing_payments_closed"
    closed = refused(lambda: billing_payments.reverse_payment(db, row.id))
    assert closed == "billing_payments_closed"


def test_a_payment_written_by_mistake_is_taken_back_once(
    db,
    owner,
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    row, _ = pay(db, owner, 5000)
    for _ in range(2):
        billing_payments.reverse_payment(db, row.id)
        db.commit()
    assert entries(db, owner) == [
        ("charge", 5000),
        ("payment", -5000),
        ("reversal", 5000),
    ]
    assert bills(db, owner) == [("cancelled", 5000), ("open", 5000)]
    # Only a payment can be taken back.
    charge = db.query(BillingAccountEntry).filter_by(kind="charge").one()
    assert (
        refused(lambda: billing_payments.reverse_payment(db, charge.id))
        == "billing_payment_not_found"
    )


def test_a_bill_a_credit_covered_is_cancelled_not_paid(
    db,
    owner,
    open_bills,  # noqa: F811
):
    """No money arrived, so no receipt may be asked for it."""
    event = close_march(db, owner, open_bills)
    cancel(db, event, date(2027, 4, 20))
    run()
    assert (owes(db, owner), bills(db, owner)) == (0, [("cancelled", 5000)])
    assert db.query(BillingAdjustment).one().kind == "refund"


def test_the_account_stays_after_the_page_is_deleted(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    producer_id = owner.producer_id
    db.query(BillingAccountEntry).update({"producer_id": None})
    db.query(BillingPaymentRequest).update({"producer_id": None})
    db.commit()
    assert billing_account.balance(db, producer_id) == 5000
    assert billing_payments.open_request(db, producer_id).amount_agorot == 5000


def test_the_job_leaves_other_businesses_alone_when_one_fails(
    db,
    owner,
    switched_on,
    days,
    monkeypatch,  # noqa: F811
):
    other = billed(db, "גבינות הנחל", "other@farm.co.il")
    book(db, other, 1500)
    book(db, owner, 1500)
    days(APRIL)
    run()
    real = billing_account.charge

    def broken(db, row):
        if row.producer_id == owner.producer_id:
            raise RuntimeError("boom")
        real(db, row)

    monkeypatch.setattr(billing_month.billing_account, "charge", broken)
    days(CLOSED_ON)
    run()
    # Not charged and not closed: tomorrow's run tries again.
    assert (statement(db, owner).status, entries(db, owner)) == ("sent", [])
    assert (statement(db, other).status, entries(db, other)) == (
        "due",
        [("charge", 5000)],
    )
    assert statement(db, owner, BILLED_FROM).total_agorot == 5000


# ---------- what the review found (29/12/2026) ----------


def test_a_payment_taken_back_can_be_written_again(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    first, _ = pay(db, owner, 5000, "88")
    billing_payments.reverse_payment(db, first.id)
    db.commit()
    again, new = pay(db, owner, 5000, "88")
    assert new and again.id != first.id
    assert owes(db, owner) == 0
    assert pay(db, owner, 5000, "88") == (again, False)
    [account] = billing_payments.list_accounts(db)
    assert [p["reference"] for p in account["payments"]] == ["88", "88"]


def test_one_reference_on_two_days_is_refused(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    pay(db, owner, 1000, "88")
    earlier = CLOSED_ON - timedelta(days=1)
    why = refused(lambda: pay(db, owner, 1000, "88", paid_on=earlier))
    assert why == "billing_payment_reference_used"


def test_nobody_is_asked_to_pay_before_the_phase_moves(
    db,
    owner,
    open_bills,
    monkeypatch,  # noqa: F811
):
    """Every blocker holds the phase, and the phase holds the bills."""
    monkeypatch.setattr(pricing, "BILLING_PHASE", "launch")
    close_march(db, owner, open_bills)
    assert bills(db, owner) == []
    assert refused(lambda: pay(db, owner, 5000)) == "billing_payments_closed"


def test_a_business_marked_as_a_test_is_not_asked_to_pay(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    db.get(Producer, owner.producer_id).is_test = True
    db.commit()
    run()  # the daily run, with nobody touching its account
    assert bills(db, owner) == [("cancelled", 5000)]


def test_the_rows_of_nobody_are_not_the_rows_of_every_deleted_business(db):
    with pytest.raises(ValueError):
        billing_account.balance(db, None)


@pytest.mark.parametrize("cancelled, counts", [(700, True), (1500, False)])
def test_a_reduced_month_that_fell_under_the_smallest_charge_is_not_used_up(
    db,
    owner,
    open_bills,
    monkeypatch,
    cancelled,
    counts,  # noqa: F811
):
    """2,500 ₪ at 3% is 60 ₪; what is left is over 20 ₪, or under it."""
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", None)
    book(db, owner, 2500 - cancelled)
    row = book(db, owner, cancelled, day=date(2027, 3, 20))
    open_bills(APRIL)
    run()
    assert statement(db, owner).uses_joiner_month is True
    cancel(db, row, CLOSED_ON)
    open_bills(CLOSED_ON)
    run()
    assert statement(db, owner).uses_joiner_month is counts


def test_a_reduced_month_lowered_after_a_credit_is_not_used_up(
    db,
    owner,
    open_bills,
    monkeypatch,  # noqa: F811
):
    """60 ₪ charged, 30 ₪ credited for a booking, 15 ₪ taken off by hand: what
    is left, 15 ₪, is under the smallest charge."""
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", None)
    book(db, owner, 1500)
    row = book(db, owner, 1000, day=date(2027, 3, 20))
    open_bills(APRIL)
    run()
    open_bills(CLOSED_ON)
    run()
    cancel(db, row, CLOSED_ON)
    run()
    month = statement(db, owner)
    assert (month.total_agorot, month.uses_joiner_month) == (6000, True)
    billing_report.lower_statement(
        db, month.id, amount=1500, reason="הנחה", seen_total=6000
    )
    assert statement(db, owner).uses_joiner_month is False
