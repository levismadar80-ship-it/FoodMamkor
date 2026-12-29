"""MEH-4467: rules of charging a business that no test held.

Found by planting faults in the billing services (mutmut): each test here fails
on a fault that every other test let through. The rules: what a bill says and
to whom, one business's rows are never touched for another, a month's first and
last minute, and what the admin and the owner read.
"""

from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import UUID

import pytest
from sqlalchemy import literal, true
from sqlalchemy.orm import Session

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingNotice,
    BillingReceipt,
    BillingReceiptDetails,
    BillingStatement,
)
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.models.models import Producer
from app.models.product_orders import ProductOrderEvent
from app.services import (
    billing_account,
    billing_bills,
    billing_closing,
    billing_debt,
    billing_ledger,
    billing_mail,
    billing_month,
    billing_notice,
    billing_notice_reach,
    billing_objection,
    billing_payments,
    billing_price_change,
    billing_provider,
    billing_receipt_details,
    billing_receipts,
    billing_refund,
    billing_report,
    billing_start_signal,
    billing_statement,
    billing_track,
    billing_unmarked_orders,
)
from app.services.billing_summary import Month
from app.utils.clock import israel_today, utc_now
from test_meh3180_billing_mail import bounced, march, words  # noqa: F401
from test_meh3180_billing_mail import mail as resend  # noqa: F401 — fixture
from test_meh3180_billing_notice import charged_months
from test_meh3180_billing_signals import Shop, listed, order
from test_meh3180_closing import mid_april, rows_of  # noqa: F401
from test_meh3180_debt_stop import owing, stopped, today  # noqa: F401 — fixtures
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    BILLED_FROM,
    admin,
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    statement,
    switched_on,
)
from test_meh3180_payment_link import company  # noqa: F401 — fixture
from test_meh3180_running_account import (  # noqa: F401 — fixtures
    CLOSED_ON,
    close_march,
    days,
    open_bills,
    owes,
    pay,
)
from test_meh3180_unmarked_orders import ENDED, charged_shop, past_order

APRIL = date(2027, 4, 1)


def neighbour(db):
    return billed(db, name="משק שכן", email="neighbour@farm.co.il")


# ---------- the email of a bill ----------


@pytest.fixture
def told(monkeypatch):
    """What the words of a bill are given to say."""
    facts = []

    def bill_words(about):
        facts.append(about)
        return "חשבון", "גוף"

    monkeypatch.setattr(billing_bills, "BILL_WORDS", bill_words)
    return facts


def test_a_bill_names_the_business_its_sum_and_its_own_link(  # noqa: PLR0913 — fixtures
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    resend,  # noqa: F811
    company,  # noqa: F811
    told,
):
    bill = march(db, owner, today)
    assert told == [("משק הדגן", 5000, f"https://pay.example/{bill.id}")]


def test_with_no_payment_company_a_bill_has_no_link(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    resend,  # noqa: F811
    told,
):
    march(db, owner, today)
    assert [facts.pay_url for facts in told] == [None]


def test_a_bill_with_nobody_to_send_it_to_starts_no_days(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    resend,  # noqa: F811
    told,
):
    book(db, owner, 1500)
    today(APRIL)
    run()
    owner.email_verified = False
    db.commit()
    today(CLOSED_ON)
    run()
    bill = billing_payments.open_request(db, owner.producer_id)
    assert (told, bill.sent_at, bill.due_on) == ([], None, None)


# ---------- a notice that came back ----------


def notice(  # noqa: PLR0913 — one per fact
    db, producer_id, mail_id, *, ends_on, bounces=0, kind="price_change"
):
    row = BillingNotice(
        producer_id=producer_id,
        producer_ref=producer_id,
        kind=kind,
        sent_at=utc_now(),
        ends_on=ends_on,
        price_list_version=pricing.current_price_list().version,
        resend_email_id=mail_id,
        bounces=bounces,
    )
    db.add(row)
    db.commit()
    return row


def test_each_notice_that_came_back_is_counted_and_each_is_taken_back(
    db,
    owner,  # noqa: F811
):
    """The first already ran out, so it stands; the next is taken back."""
    db.query(BillingNotice).delete()
    other = neighbour(db)
    db.query(BillingNotice).delete()
    ended = israel_today() - timedelta(days=1)
    over = notice(db, owner.producer_id, "re_over", ends_on=ended)
    running = notice(
        db, other.producer_id, "re_run", ends_on=ended + timedelta(days=30), bounces=2
    )
    bounced(db, "re_over")
    bounced(db, "re_run")
    assert billing_notice_reach.keep_undelivered(db) == 2
    db.refresh(over)
    db.refresh(running)
    assert (over.bounces, over.ends_on) == (1, ended)
    assert (running.bounces, running.sent_at, running.ends_on) == (3, None, None)


def test_a_notice_still_runs_on_its_last_day(db, owner):  # noqa: F811
    db.query(BillingNotice).delete()
    row = notice(db, owner.producer_id, "re_1", ends_on=israel_today())
    bounced(db, "re_1")
    billing_notice_reach.keep_undelivered(db)
    db.refresh(row)
    assert row.ends_on is None


def test_of_two_notices_the_one_that_ends_last_is_under_way(db, owner):  # noqa: F811
    db.query(BillingNotice).delete()
    soon, late = (israel_today() + timedelta(days=n) for n in (10, 30))
    notice(db, owner.producer_id, "re_soon", ends_on=soon, kind="joiner_end")
    last = notice(db, owner.producer_id, "re_late", ends_on=late, kind="start")
    assert billing_track.open_notice(db, owner.producer_id).id == last.id


def test_a_change_to_one_account_holds_that_account_alone(db, owner):  # noqa: F811
    """A second change to it has to wait; one to another business does not."""
    other = neighbour(db)

    def free(producer_id):
        with Session(db.get_bind()) as second:
            row = second.query(BusinessBilling.producer_id).filter(
                BusinessBilling.producer_id == producer_id
            )
            return row.with_for_update(skip_locked=True).first() is not None

    assert free(owner.producer_id)
    billing_account.lock_billing(db, owner.producer_id)
    assert not free(owner.producer_id)
    assert free(other.producer_id)


@pytest.mark.parametrize("lock", [False, True])
def test_a_notice_is_held_only_for_the_one_who_answers_it(db, owner, lock):  # noqa: F811
    """Choosing a track holds the notice, so two answers can't cross; reading doesn't."""
    db.query(BillingNotice).delete()
    ends = israel_today() + timedelta(days=10)
    row = notice(db, owner.producer_id, "re_held", ends_on=ends, kind="start")
    billing_track.open_notice(db, owner.producer_id, lock=lock)
    with Session(db.get_bind()) as second:
        same = second.query(BillingNotice.id).filter(BillingNotice.id == row.id)
        free = same.with_for_update(skip_locked=True).first() is not None
    assert free is not lock


def test_a_notice_and_a_summary_that_came_back_are_counted_together(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    resend,  # noqa: F811
):
    book(db, owner, 1500)
    run()
    db.query(BillingNotice).update({"resend_email_id": "re_notice"})
    db.commit()
    bounced(db, "re_notice")
    # The stand-in for sending gives the summary no id of its own.
    db.query(BillingStatement).update({"resend_email_id": "re_summary"})
    db.commit()
    bounced(db, "re_summary")
    assert billing_notice_reach.keep_undelivered(db) == 2


# ---------- one business is never touched for another ----------


def test_a_business_that_leaves_closes_only_its_own_months(
    client,
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    other = neighbour(db)
    for who in (owner, other):
        book(db, who, 1500)
    mail["answer"] = "failed"
    run()  # both are drafts: neither email left
    before = rows_of(db, other.producer_id)
    assert before == [(BILLED_FROM, "draft", 5000)]
    found = billing_closing._open_summaries(db, owner.producer_id)
    assert [row.producer_id for row in found] == [owner.producer_id]
    billing_closing.last_summary_left(db, found[0].id)
    db.commit()
    assert rows_of(db, owner.producer_id) == [(BILLED_FROM, "sent", 5000)]
    assert rows_of(db, other.producer_id) == before


def test_only_a_month_that_is_not_closed_is_held_for_a_delete(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    assert statement(db, owner).status == "due"
    assert billing_closing._open_summaries(db, owner.producer_id) == []


@pytest.mark.parametrize("notices_open, is_test", [(False, False), (True, True)])
def test_the_account_is_closed_only_for_a_business_that_is_charged(
    monkeypatch, notices_open, is_test
):
    """Either one is enough to leave the account alone."""
    closed = []
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", notices_open)
    monkeypatch.setattr(billing_closing, "_close_months", lambda *a: closed.append(a))
    billing_closing.close_account(None, SimpleNamespace(is_test=is_test))
    assert closed == []


def test_a_summary_that_fails_is_reported_and_the_delete_goes_on(db, monkeypatch):
    """Nobody else would hear that a business left with its last months open."""
    reported, broken = [], RuntimeError("cannot sum up")

    def fail(_db, _producer):
        raise broken

    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr(billing_closing, "_close_months", fail)
    monkeypatch.setattr(
        billing_closing,
        "capture_background_exception",
        lambda exc, task: reported.append((exc, task)),
    )
    billing_closing.close_account(db, SimpleNamespace(is_test=False))
    assert reported == [(broken, "billing_closing")]


def test_a_bill_counts_only_its_own_money_and_only_since_it_was_opened(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    other = neighbour(db)
    book(db, other, 1500)
    close_march(db, owner, open_bills)
    bill = billing_payments.open_request(db, owner.producer_id)
    assert billing_payments._money_since(db, bill) == 0
    pay(db, other, 5000, reference="other")
    assert billing_payments._money_since(db, bill) == 0
    pay(db, owner, 1000)
    assert billing_payments._money_since(db, bill) == 1000
    bill.created_at = utc_now() + timedelta(minutes=1)
    db.flush()
    assert billing_payments._money_since(db, bill) == 0


def test_a_month_is_asked_for_only_by_its_own_businesss_bill(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    other = neighbour(db)
    book(db, other, 1500)
    close_march(db, owner, open_bills)
    for who in (owner, other):
        month = literal(statement(db, who).id)
        asking = db.query(BillingPaymentRequest).filter(
            billing_debt.asks_for(BillingPaymentRequest, month)
        )
        assert [bill.producer_ref for bill in asking] == [who.producer_id]


def test_a_bill_opened_in_the_same_moment_as_its_charge_asks_for_it(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    bill = db.query(BillingPaymentRequest).one()
    charge = db.query(BillingAccountEntry).filter_by(kind="charge").one()
    month = literal(statement(db, owner).id)
    asking = db.query(BillingPaymentRequest).filter(
        billing_debt.asks_for(BillingPaymentRequest, month)
    )
    for later, asked in ((0, 1), (1, 0)):
        charge.created_at = bill.created_at + timedelta(seconds=later)
        db.flush()
        assert asking.count() == asked


def test_only_a_month_that_is_due_and_was_asked_for_can_be_objected_to(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    month = statement(db, owner)

    def refusal():
        with pytest.raises(billing_objection.ObjectionRefused) as caught:
            billing_objection.object_to_bill(db, month, "לא הייתה הזמנה כזאת")
        return str(caught.value)

    month.status = "sent"  # asked for, but not due
    assert refusal() == "billing_objection_no_bill"
    month.status = "due"  # due, but no bill asks for it
    bill = billing_payments.open_request(db, owner.producer_id)
    bill.created_at = utc_now() - timedelta(days=400)
    db.flush()
    assert refusal() == "billing_objection_no_bill"


def test_a_monthly_plan_runs_until_it_is_stopped_and_a_yearly_one_a_year():
    plan = billing_statement.Subscription("monthly", APRIL)
    assert plan.end() is None
    assert replace(plan, ends_before=date(2029, 4, 1)).end() == date(2029, 4, 1)
    yearly = replace(plan, plan="yearly")
    assert yearly.end() == date(2028, 4, 1)
    assert replace(yearly, ends_before=date(2027, 9, 1)).end() == date(2027, 9, 1)


def test_what_one_business_paid_does_not_lower_what_another_owes(
    db,
    owing,  # noqa: F811
    today,  # noqa: F811
):
    other = neighbour(db)
    book(db, other, 1500)
    run()
    today(date(2027, 5, 20))
    run()
    assert owes(db, other) == 5000
    pay(db, other, 5000, reference="other")
    bill = billing_payments.open_request(db, owing.producer_id)
    assert billing_debt.unpaid(db, bill) == 5000
    assert stopped(db, owing)


def test_a_report_that_waits_is_shown_on_its_own_month_only(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
):
    other = neighbour(db)
    for who in (owner, other):
        book(db, who, 1500)
    run()
    mine, theirs = statement(db, owner), statement(db, other)
    for row, status in ((theirs, "open"), (mine, "rejected")):
        db.add(
            BillingAdjustment(
                producer_id=row.producer_id,
                producer_ref=row.producer_ref,
                statement_id=row.id,
                kind="objection",
                status=status,
                reason="לא הגיעו",
                answered_at=None if status == "open" else utc_now(),
            )
        )
    db.commit()
    assert billing_report._open_reports(db, [mine.id]) == {}
    assert billing_report._open_reports(db, [mine.id, theirs.id]) == {theirs.id: 1}


# ---------- which bookings a month holds ----------


@pytest.mark.parametrize(
    "israel_hour, inside",
    [
        ((2027, 2, 28, 21, 59), False),
        ((2027, 2, 28, 22, 0), True),  # 1/3, 00:00 in Israel
        ((2027, 3, 31, 20, 59), True),
        ((2027, 3, 31, 21, 0), False),  # 1/4, 00:00, summer time by now
    ],
)
def test_a_month_begins_and_ends_at_midnight_in_israel(israel_hour, inside):
    march_of = SimpleNamespace(month=date(2027, 3, 1), producer_ref="a")
    at = datetime(*israel_hour, tzinfo=timezone.utc)
    booking = SimpleNamespace(status="counted", producer_ref="a", occurred_at=at)
    assert billing_objection._is_in(march_of, booking) is inside


@pytest.mark.parametrize(
    "refused",
    [
        billing_objection.ObjectionRefused,
        billing_payments.PaymentRefused,
        billing_report.ReportRefused,
    ],
)
def test_a_refusal_names_itself_in_the_log(refused):
    assert str(refused("billing_why")) == "billing_why"


# ---------- what is read ----------


def test_the_newest_receipt_is_first_and_carries_its_own_month(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
):
    book(db, owner, 1500)
    run()
    of_march = statement(db, owner)
    written = datetime(2027, 5, 1, tzinfo=timezone.utc)
    for number, issued, minutes, month in [
        ("old", date(2027, 4, 1), 9, None),
        ("first", date(2027, 5, 1), 1, of_march.id),
        ("second", date(2027, 5, 1), 2, None),
    ]:
        db.add(
            BillingReceipt(
                producer_id=owner.producer_id,
                producer_ref=owner.producer_id,
                statement_id=month,
                kind="receipt",
                provider="fake",
                provider_document_id=number,
                document_url=f"https://docs.example/{number}",
                number=number,
                issued_on=issued,
                amount_agorot=5000,
                created_at=written + timedelta(minutes=minutes),
            )
        )
    db.commit()
    rows = billing_receipts.list_receipts(db, owner.producer_id)
    assert [(row["number"], row["month"]) for row in rows] == [
        ("second", None),
        ("first", "2027-03"),
        ("old", None),
    ]


def test_the_start_signal_says_how_many_businesses_and_from_which_sum():
    subject, body = billing_start_signal.build_email(
        {
            "month": "2027-03",
            "businesses_over_two_months": 7,
            "threshold_agorot": 100_000,
            "expected_commission_agorot": 2_000,
            "start_billing_months": 2,
            "start_billing_businesses": 5,
        }
    )
    assert subject == "מהמקור - הגיע הזמן להתחיל לגבות"
    assert "היו 7 בתי עסק עם הזמנות בתשלום של 1,000 ₪ ומעלה" in body
    days_ahead = pricing.current_price_list().notice_days
    assert f"רק {days_ahead} יום אחרי הודעה" in body


def test_a_new_price_list_names_every_price_that_moved(monkeypatch):
    monkeypatch.setattr(billing_price_change, "_bags_on", lambda: True)
    old = pricing.PRICE_LISTS[2]
    new = replace(
        old,
        threshold_paid_bookings_agorot=60_000,
        min_charge_agorot=3_000,
        dispute_days=21,
        rescue_bag_fee_agorot=300,
        subscriber_bag_fee_agorot=150,
    )
    assert billing_price_change.changed_lines(old, new) == [
        "סכום ההזמנות בחודש שאין עליו עמלה: 600 ₪ במקום 500 ₪",
        "הסכום הקטן ביותר שגובים בחודש: 30 ₪ במקום 20 ₪",
        "עד כמה ימים מהסיכום החודשי אפשר לדווח לנו על הזמנה שלא התקיימה: 21 במקום 14",
        "עמלה בלי מנוי על כל סל הפתעה שנאסף: 3 ₪ במקום 2 ₪",
        "עמלה עם מנוי על כל סל הפתעה שנאסף: 1.50 ₪ במקום 1 ₪",
    ]


def test_a_fee_that_stays_says_its_number():
    assert billing_price_change._own_fee(5, 5) == "העמלה שלכם לא משתנה: 5%."


# ---------- one business, or one order, is never taken for another ----------


def test_the_rows_of_one_deleted_business_are_not_those_of_another(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
):
    other = neighbour(db)
    for who in (owner, other):
        book(db, who, 1500)
    run()
    refs = [owner.producer_id, other.producer_id]
    for row in db.query(BillingStatement):
        row.producer_id = None  # what deleting the page does
    db.flush()
    for ref in refs:
        rows = db.query(BillingStatement).filter(
            billing_account.account_rows(BillingStatement, ref)
        )
        assert [row.producer_ref for row in rows] == [ref]


def test_an_objection_holds_only_what_is_left_of_its_own_month(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    """2,000 of the 5,000 were paid. What another business was charged before
    does not raise what is held."""
    other = neighbour(db)
    book(db, other, 1500)
    close_march(db, owner, open_bills)
    earlier = db.query(BillingAccountEntry).filter_by(
        producer_ref=other.producer_id, kind="charge"
    )
    earlier.one().created_at = utc_now() - timedelta(days=2)
    db.commit()  # reading the month below would drop it
    month = statement(db, owner)
    billing_objection.object_to_bill(db, month, "לא הייתה הזמנה כזאת")
    pay(db, owner, 2000)
    held = db.query(billing_debt._objected(true())).filter(
        BillingPaymentRequest.producer_ref == owner.producer_id
    )
    assert {row[0] for row in held} == {3000}


def test_a_sum_that_was_corrected_can_still_be_objected_to(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    month = statement(db, owner)
    db.add(
        BillingAdjustment(
            producer_id=month.producer_id,
            producer_ref=month.producer_ref,
            statement_id=month.id,
            kind="manual",
            status="accepted",
            amount_agorot=-100,
            reason="תיקון",
            answered_at=utc_now(),
        )
    )
    db.flush()
    row = billing_objection.object_to_bill(db, month, "לא הייתה הזמנה כזאת")
    assert (row.kind, row.statement_id) == ("objection", month.id)


def test_a_payment_that_was_taken_back_is_not_money_that_came_in(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    bill = billing_payments.open_request(db, owner.producer_id)
    row, _ = pay(db, owner, 1000)
    billing_payments.reverse_payment(db, row.id)
    assert billing_payments._money_since(db, bill) == 0


def test_an_order_is_the_business_s_cancel_only_by_its_own_event(db):
    shop = Shop(db)
    order(db, shop, "cancelled", by="business")
    order(db, shop, "cancelled", by="customer")
    marked = order(db, shop, "confirmed", by="business")
    marked.status = "cancelled"  # accepted by the business, cancelled by the customer
    db.commit()
    assert [row["cancelled_orders"] for row in listed(db).values()] == [1]


def test_an_order_another_business_entered_is_not_the_cancelled_one(db):
    order(db, Shop(db), "cancelled", by="business")
    order(db, Shop(db), "confirmed", source="owner")
    assert [row["reentered_orders"] for row in listed(db).values()] == [0]


@pytest.mark.parametrize(("days_after", "counted"), [(6, 1), (8, 0)])
def test_only_an_order_entered_around_the_cancel_is_the_same_one(
    db, days_after, counted
):
    shop = Shop(db)
    cancelled = order(db, shop, "cancelled", by="business")
    again = order(db, shop, "confirmed", source="owner")
    cancelled.closed_at = utc_now() - timedelta(days=10)
    again.created_at = cancelled.closed_at + timedelta(days=days_after)
    db.commit()
    assert [row["reentered_orders"] for row in listed(db).values()] == [counted]


# ---------- leaving ----------


def test_the_newest_month_is_forgiven_first(monkeypatch):
    """What a credit already covered is the oldest month's."""
    march_row, april_row = (
        SimpleNamespace(
            id=month,
            month=month,
            producer_id=1,
            producer_ref=1,
            total_agorot=1000,
            adjustment_agorot=0,
            status="due",
        )
        for month in (date(2027, 3, 1), APRIL)
    )
    monkeypatch.setattr(
        billing_closing.billing_month,
        "refresh_total",
        lambda _db, row: setattr(row, "total_agorot", 1000 + row.adjustment_agorot),
    )
    db = SimpleNamespace(add=lambda _row: None)
    billing_closing._forgive(db, None, [march_row, april_row], 1000)
    assert (march_row.status, march_row.total_agorot) == ("due", 1000)
    assert (april_row.status, april_row.total_agorot) == ("nothing_due", 0)
    # A newer month with nothing in it does not hide the older one.
    billing_closing._forgive(db, None, [march_row, april_row], 1000)
    assert (march_row.status, march_row.total_agorot) == ("nothing_due", 0)


def test_only_a_summary_that_waits_begins_its_days(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    month = statement(db, owner)
    before = (month.status, month.sent_at, month.dispute_until)
    billing_closing.last_summary_left(db, month.id)
    assert (month.status, month.sent_at, month.dispute_until) == before


# ---------- what a business is told ----------


def test_the_commission_in_words_is_the_one_of_its_track(monkeypatch):
    prices = pricing.PRICE_LISTS[2]
    monkeypatch.setattr(billing_notice, "_bags_on", lambda: True)
    assert [
        billing_notice._commission_words(prices, reduced=reduced)
        for reduced in (False, True)
    ] == [
        "5% על הזמנה בתשלום ו-2 ₪ על סל הפתעה שנאסף",
        "3% על הזמנה בתשלום ו-1 ₪ על סל הפתעה שנאסף",
    ]
    monkeypatch.setattr(billing_notice, "_bags_on", lambda: False)
    assert billing_notice._commission_words(prices, reduced=False) == (
        "5% על הזמנה בתשלום"
    )


def test_each_track_in_words_names_its_own_commission():
    prices = pricing.PRICE_LISTS[2]

    def percent(track, *, joiner=False):
        line = billing_notice.track_words(track, prices, joiner=joiner)
        return line.split("%")[0][-1]

    tracks = ("monthly", "yearly", "commission")
    assert [percent(track) for track in tracks] == ["3", "3", "5"]
    assert percent("commission", joiner=True) == "3"


def test_the_joining_day_is_the_day_in_israel(monkeypatch):
    """23:30 on 31/12 in London is already the new year here."""
    late = datetime(2026, 12, 31, 23, 30, tzinfo=timezone.utc)
    opened = SimpleNamespace(owner_joined_on=None, created_at=late)
    assert billing_track.joined_on(opened) == date(2027, 1, 1)
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2027, 1, 1))
    assert not billing_track.joiner_notice("start", opened)
    opened.owner_joined_on = date(2026, 12, 31)
    assert billing_track.joiner_notice("start", opened)
    assert not billing_track.joiner_notice("price", opened)


def test_a_launch_business_reads_that_its_own_rate_stays(monkeypatch):
    prices = pricing.PRICE_LISTS[2]
    monkeypatch.setattr(billing_track, "open_notice", lambda *_: None)
    monkeypatch.setattr(billing_track, "at_reduced_rate", lambda *_: True)
    words_of = billing_price_change._own_words(
        None, SimpleNamespace(id=1), APRIL, prices, prices
    )
    assert words_of == (
        "אצלכם: הצטרפתם בתקופת ההשקה, ולכן קיבלתם במתנה את העמלה של מנוי, "
        "בלי דמי מנוי. העמלה שלכם לא משתנה: 3%. דמי מנוי עדיין לא תשלמו, "
        "ולפני שהמתנה תיגמר נודיע לכם."
    )


@pytest.mark.parametrize("is_test", [True, False])
def test_a_bill_goes_to_the_owner_and_is_marked_as_a_test_for_a_test_account(  # noqa: PLR0913 — fixtures
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    resend,  # noqa: F811
    monkeypatch,
    is_test,
):
    owner.is_test = is_test
    db.commit()
    sent = []

    def send(to, *_, kind, test_cause):
        sent.append((to, kind, test_cause))
        return "sent"

    monkeypatch.setattr(billing_bills, "send_email_result", send)
    monkeypatch.setattr(billing_bills, "BILL_WORDS", lambda about: ("חשבון", "גוף"))
    march(db, owner, today)
    assert sent == [(owner.email, billing_bills.KIND_BILL, is_test)]


@pytest.mark.parametrize(
    ("kind", "quantity", "left"),
    [("order", 1, (1, 10000, 900)), ("rescue_bag", 2, (1, 10000, 700))],
)
def test_what_is_left_after_a_refund_pays_by_the_prices_of_its_own_day(
    monkeypatch, kind, quantity, left
):
    """Half of 200 ₪ was given back, and the prices have changed since."""
    then = replace(
        pricing.PRICE_LISTS[2],
        version=99,
        effective_from="2099-01-01",
        paid_booking_percent=9,
        rescue_bag_fee_agorot=700,
    )
    monkeypatch.setitem(pricing.PRICE_LISTS, 99, then)
    row = BillableEvent(
        kind=kind,
        quantity=quantity,
        base_amount_agorot=20000,
        fee_agorot=1800,
        price_list_version=99,
        refunded_agorot=10000,
    )
    assert billing_refund.left_after_refund(row) == left


# ---------- whose row it is, and which one ----------


def test_charging_begins_only_after_the_business_s_own_start_notice(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
):
    """Another business's notice, or one about something else, begins nothing."""
    other = neighbour(db)
    db.query(BillingNotice).delete()
    begun = pricing.CHARGING_FROM + timedelta(days=40)
    notice(db, other.producer_id, "re_other", ends_on=begun, kind="start")
    notice(db, owner.producer_id, "re_price", ends_on=begun)
    assert billing_month.billed_from(db, owner.producer_id) is None
    mine = notice(db, owner.producer_id, "re_mine", ends_on=begun, kind="start")
    first = billing_month.billed_from(db, owner.producer_id)
    assert first == billing_track.first_day(mine) > pricing.CHARGING_FROM
    mine.sent_at = mine.ends_on = None  # the email came back: nobody was told
    db.commit()
    assert billing_month.billed_from(db, owner.producer_id) is None


def test_the_rate_of_one_business_does_not_end_by_a_notice_to_another(
    db,
    owner,  # noqa: F811
    monkeypatch,
):
    other = neighbour(db)
    monkeypatch.setattr(billing_month, "_joiner_months", lambda _producer: 12)
    notice(db, other.producer_id, "re_end", ends_on=BILLED_FROM, kind="joiner_end")
    month = Month(BILLED_FROM.year + 1, BILLED_FROM.month)
    used = [
        billing_month._joiner_months_used(db, db.get(Producer, who.producer_id), month)
        for who in (owner, other)
    ]
    assert used == [0, 12]


def test_an_objection_of_one_business_does_not_use_up_that_of_another(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    other = neighbour(db)
    book(db, other, 1500)
    close_march(db, owner, open_bills)
    for who in (owner, other):
        row = billing_objection.object_to_bill(db, statement(db, who), "לא הייתה כזאת")
        assert row.producer_ref == who.producer_id


def test_the_last_charge_is_the_newest_by_its_day_and_then_by_its_hour(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    march_charge = db.query(BillingAccountEntry).filter_by(kind="charge").one()

    def charge(source, *, days_later, hours_later):
        row = BillingAccountEntry(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="charge",
            source=source,
            amount_agorot=5000,
            happened_on=march_charge.happened_on + timedelta(days=days_later),
            created_at=march_charge.created_at + timedelta(hours=hours_later),
        )
        db.add(row)
        db.flush()
        return row

    charge("written late, about an old day", days_later=-30, hours_later=9)
    same_day = charge("same day, later", days_later=0, hours_later=1)
    assert billing_payments.last_charge(db, owner.producer_id).id == same_day.id
    newer = charge("a newer day", days_later=30, hours_later=-1)
    assert billing_payments.last_charge(db, owner.producer_id).id == newer.id


# ---------- held while it is changed ----------


def held(db, column, row_id):
    """Would a second connection have to wait for this row?"""
    with Session(db.get_bind()) as second:
        row = second.query(column).filter(column == row_id)
        return row.with_for_update(skip_locked=True).first() is None


def test_a_delete_holds_the_account_and_its_open_months_only(
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    other = neighbour(db)
    for who in (owner, other):
        book(db, who, 1500)
    run()
    months = [statement(db, who).id for who in (owner, other)]
    db.commit()
    billing_closing.hold_for_delete(db, owner.producer_id)
    accounts = [who.producer_id for who in (owner, other)]
    account = BusinessBilling.producer_id
    assert [held(db, account, one) for one in accounts] == [True, False]
    assert [held(db, BillingStatement.id, one) for one in months] == [True, False]


def test_open_months_are_taken_from_the_oldest(
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    """Two that hold them in different orders could each wait for the other."""
    book(db, owner, 1500)
    run()
    newer = statement(db, owner)
    fields = {
        column.name: getattr(newer, column.name)
        for column in BillingStatement.__table__.columns
        if column.name not in ("id", "month", "created_at", "updated_at")
    }
    older = BillingStatement(**fields, month=date(newer.month.year, 1, 1))
    db.add(older)
    db.commit()
    found = billing_closing._open_summaries(db, owner.producer_id)
    assert [row.id for row in found] == [older.id, newer.id]


def test_a_company_with_exactly_the_ways_we_need_makes_one_link_at_a_time(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
    company,  # noqa: F811
):
    close_march(db, owner, open_bills)
    company.ways = billing_provider.NEEDED_WAYS
    bill = billing_payments.open_request(db, owner.producer_id)
    db.commit()
    assert billing_provider.link_for(db, bill)
    assert held(db, BillingPaymentRequest.id, bill.id)
    db.commit()
    billing_provider.link_for(db, bill)  # it has its link by now: only read
    assert held(db, BillingPaymentRequest.id, bill.id)
    company.ways = frozenset({"card"})
    with pytest.raises(billing_provider.ProviderNotFit, match=company.name):
        billing_provider.link_for(db, bill)


def test_only_the_business_s_own_orders_whose_time_passed_are_open(db):
    """From the first moment looked at to this one, by the hour agreed on."""
    shop, other = charged_shop(db), charged_shop(db)
    since = ENDED - timedelta(days=3)
    long_ago = since - timedelta(minutes=1)
    not_yet = ENDED + timedelta(minutes=1)
    past_order(db, other)
    past_order(db, shop, ended=long_ago)
    past_order(db, shop, ended=not_yet)
    agreed_later = {"handover_start": ENDED, "handover_end": not_yet}
    past_order(db, shop, **agreed_later)
    last = [past_order(db, shop, id=UUID(int=n)) for n in (2, 1)]
    first = past_order(db, shop, ended=since)
    found = billing_unmarked_orders._open_orders(db, shop.producer, since, ENDED)
    assert [one.row.id for one in found] == [first.id, last[1].id, last[0].id]


# ---------- what came back, and what the owner reads ----------


def test_only_a_mail_that_did_not_arrive_comes_back_and_only_once(db, owner):  # noqa: F811
    other = neighbour(db)
    db.query(BillingNotice).delete()
    ends = israel_today() + timedelta(days=10)
    lost = notice(db, owner.producer_id, "re_lost", ends_on=ends)
    notice(db, other.producer_id, "re_fine", ends_on=ends)
    bounced(db, "re_fine", kind="email.delivered")
    bounced(db, "re_lost")
    back = billing_mail.came_back(db, BillingNotice)
    assert [row.id for row, _when in back] == [lost.id]
    lost.sent_at = lost.ends_on = None
    lost.undelivered_at = utc_now()
    db.commit()
    assert billing_mail.came_back(db, BillingNotice) == []


def test_the_newest_notice_that_was_sent_says_if_the_business_was_reached(
    db,
    owner,  # noqa: F811
):
    db.query(BillingNotice).delete()
    now, ends = utc_now(), israel_today() + timedelta(days=10)
    newest = notice(db, owner.producer_id, "re_new", ends_on=ends)
    begun = notice(db, owner.producer_id, "re_start", ends_on=ends, kind="start")
    waiting = notice(db, owner.producer_id, "re_wait", ends_on=ends, kind="joiner_end")
    waiting.sent_at = waiting.ends_on = None  # a job took it, nothing left yet
    newest.sent_at = newest.ends_on = None
    newest.undelivered_at = now
    db.commit()
    begun.sent_at = now - timedelta(days=5)  # written last, sent first
    db.commit()
    sent = billing_notice_reach._sent_notices(db)
    assert sent == {owner.producer_id: (ends, True)}


def test_only_a_reduced_month_before_this_one_is_counted_as_used(
    db,
    owner,  # noqa: F811
    monkeypatch,
):
    monkeypatch.setattr(billing_month, "_joiner_months", lambda _producer: 12)
    charged_months(db, owner, 3)  # March, April and May
    march_row = db.query(BillingStatement).order_by(BillingStatement.month).first()
    march_row.uses_joiner_month = False
    db.commit()
    producer = db.get(Producer, owner.producer_id)
    used = [
        billing_month._joiner_months_used(db, producer, Month(march_row.month.year, m))
        for m in (4, 5, 6)
    ]
    assert used == [0, 1, 2]


def test_an_objection_holds_the_account(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    month = statement(db, owner)
    db.commit()
    billing_objection.object_to_bill(db, month, "לא הייתה כזאת")
    assert held(db, BusinessBilling.producer_id, owner.producer_id)


def test_the_day_of_consent_is_the_day_in_israel(db, owner):  # noqa: F811
    db.add(
        BillingReceiptDetails(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            payer_name="משק לוי",
            email="owner@farm.co.il",
            consent_version=pricing.RECEIPT_CONSENT_VERSION,
            consented_at=datetime(2027, 3, 1, 22, 30, tzinfo=timezone.utc),
        )
    )
    db.commit()
    read = billing_receipt_details.shown(db, owner.producer_id)
    assert read["consented_on"] == date(2027, 3, 2)


def test_an_order_that_needs_nothing_does_not_hide_the_next_one(db):
    shop = charged_shop(db)
    before_the_track = datetime(2027, 2, 1, tzinfo=timezone.utc)
    past_order(db, shop, ended=ENDED - timedelta(hours=9), created_at=before_the_track)
    counted = past_order(db, shop, ended=ENDED - timedelta(hours=6))
    billing_ledger.record_product_order_handed(db, counted)
    waits = past_order(db, shop)
    back = ENDED + timedelta(hours=1)  # a no-show that was taken back
    db.add(
        ProductOrderEvent(
            order_id=waits.id,
            from_status="no_show",
            to_status="confirmed",
            actor="business",
            created_at=back,
        )
    )
    db.commit()
    since = ENDED - timedelta(days=3)
    found = list(billing_unmarked_orders._open_orders(db, shop.producer, since, ENDED))
    assert [(one.row.id, one.since) for one in found] == [(waits.id, back)]


def test_the_rate_goes_on_through_the_last_day_of_its_notice(
    db,
    owner,  # noqa: F811
    monkeypatch,
):
    monkeypatch.setattr(billing_month, "_joiner_months", lambda _producer: 12)
    month = Month(2028, 3)
    row = notice(
        db,
        owner.producer_id,
        "re_end",
        ends_on=month.start().date(),
        kind="joiner_end",
    )
    producer = db.get(Producer, owner.producer_id)
    assert billing_month._joiner_months_used(db, producer, month) == 0
    row.ends_on -= timedelta(days=1)
    db.commit()
    assert billing_month._joiner_months_used(db, producer, month) == 12


def test_an_earlier_payment_is_not_taken_off_an_objection_twice(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    """March was charged and paid; what is held is all of the month after it."""
    close_march(db, owner, open_bills)
    billing_objection.object_to_bill(db, statement(db, owner), "לא הייתה כזאת")
    charge = db.query(BillingAccountEntry).filter_by(kind="charge").one()
    for kind, amount, days_before in (("charge", 5000, 3), ("payment", -5000, 2)):
        db.add(
            BillingAccountEntry(
                producer_id=owner.producer_id,
                producer_ref=owner.producer_id,
                kind=kind,
                source=f"the month before: {kind}",
                amount_agorot=amount,
                happened_on=charge.happened_on,
                way="transfer" if kind == "payment" else None,
                created_at=charge.created_at - timedelta(days=days_before),
            )
        )
    db.commit()
    assert db.query(billing_debt._objected(true())).one() == (5000,)


def test_a_business_pays_only_by_price_lists_it_was_told_of(db, owner):  # noqa: F811
    other = neighbour(db)
    db.query(BillingNotice).delete()
    ends = date(2027, 3, 31)
    version = pricing.current_price_list().version
    notice(db, owner.producer_id, "re_mine", ends_on=ends)
    unsent = notice(db, owner.producer_id, "re_wait", ends_on=ends, kind="start")
    unsent.sent_at = unsent.ends_on = None
    notice(db, other.producer_id, "re_other", ends_on=ends + timedelta(days=30))
    db.commit()
    mine = [(version, APRIL)]
    assert billing_track.lists_told(db, owner.producer_id) == mine
    assert billing_track.every_list_told(db)[owner.producer_id] == mine


def test_the_day_a_track_ends_before_is_not_in_it():
    account = SimpleNamespace(billed_from=BILLED_FROM, approved=[(BILLED_FROM, APRIL)])
    counts = billing_statement.Account.counts
    assert counts(account, APRIL - timedelta(days=1))
    assert not counts(account, APRIL)


@pytest.mark.parametrize(("adjustment", "owed"), [(-99, True), (-100, False)])
def test_a_month_owes_a_commission_down_to_its_last_agora(adjustment, owed):
    row = SimpleNamespace(commission_agorot=100, adjustment_agorot=adjustment)
    assert billing_report._commission_owed(row) is owed


@pytest.mark.parametrize("address", ["admin@example.com", ""])
def test_the_start_signal_is_sent_only_when_there_is_someone_to_read_it(
    monkeypatch, address
):
    sent = []
    signal = billing_start_signal
    monkeypatch.setattr(pricing, "billing_is_on", lambda: False)
    monkeypatch.setattr(signal, "_sent_months", set())
    monkeypatch.setattr(signal.billing_summary, "overview", lambda *_: {})
    monkeypatch.setattr(signal, "signal_reached", lambda _view: True)
    monkeypatch.setattr(signal, "build_email", lambda _view: ("נושא", "גוף"))
    monkeypatch.setattr(signal, "settings", SimpleNamespace(admin_email=address))
    monkeypatch.setattr(
        signal, "send_email", lambda to, *_, kind: sent.append((to, kind))
    )
    assert signal.send_billing_start_signal(None) is bool(address)
    assert sent == ([(address, "admin_ops_alert")] if address else [])


def test_what_is_counted_is_said_with_bags_only_when_there_are_bags(monkeypatch):
    for bags_on, line in (
        (True, "מוצרים, קבוצות רכישה, סלי הפתעה והרשמות בתשלום"),
        (False, "מוצרים, קבוצות רכישה והרשמות בתשלום"),
    ):
        monkeypatch.setattr(billing_notice, "_bags_on", lambda on=bags_on: on)
        assert line in billing_notice._counted_words()


def test_the_rate_of_a_launch_business_is_read_by_the_notice_under_way(monkeypatch):
    prices, asked = pricing.PRICE_LISTS[2], []
    under_way = SimpleNamespace(kind="start")
    monkeypatch.setattr(billing_track, "open_notice", lambda *_: under_way)
    monkeypatch.setattr(billing_track, "running_track", lambda *_: None)
    monkeypatch.setattr(
        billing_track, "at_reduced_rate", lambda *about: bool(asked.append(about[2]))
    )
    business = SimpleNamespace(id=1)
    billing_price_change._own_words(None, business, APRIL, prices, prices)
    assert asked == [under_way]


def test_only_a_link_of_a_bill_that_is_over_is_closed_and_by_its_own_company(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
    company,  # noqa: F811
):
    close_march(db, owner, open_bills)
    bill = billing_payments.open_request(db, owner.producer_id)
    billing_provider.link_for(db, bill)
    db.commit()
    assert billing_provider.close_old_links(db) == 0  # it can still be paid
    bill.status, bill.provider = "paid", "a company we left"
    db.commit()
    assert billing_provider.close_old_links(db) == 0
    assert company.closed == []
    bill.provider = company.name
    db.commit()
    assert billing_provider.close_old_links(db) == 1
    assert company.closed == [bill.provider_ref]
