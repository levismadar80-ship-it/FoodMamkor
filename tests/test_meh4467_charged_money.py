"""MEH-4467: the account, the bill, the payment and the debt of one business.

Each test here fails on a planted fault (mutmut) that every other billing test
let through. The rules: one business's money is never read as another's, a
payment is written with its own day and reference, a bill and its reminder go
to every business that owes, once, and what is objected to is held exactly.
"""

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import true

from app import pricing
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.services import (
    billing_account,
    billing_bills,
    billing_debt,
    billing_mail,
    billing_objection,
    billing_payments,
    billing_track,
)
from app.utils.clock import utc_now
from test_meh3180_billing_mail import mail as resend  # noqa: F401 — fixture
from test_meh3180_debt_stop import DUE_ON, REMINDED, remind, send_bill, today  # noqa: F401
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    approve,
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    statement,
    switched_on,
)
from test_meh3180_running_account import (  # noqa: F401 — fixtures
    CLOSED_ON,
    close_march,
    days,
    open_bills,
    owes,
    pay,
)

APRIL = date(2027, 4, 1)


def neighbour(db, shekels=1500):
    other = billed(db, name="משק שכן", email="neighbour@farm.co.il")
    book(db, other, shekels)
    return other


def adjust(db, month, kind, amount, *, status="accepted", **more):
    row = BillingAdjustment(
        producer_id=month.producer_id,
        producer_ref=month.producer_ref,
        statement_id=month.id,
        kind=kind,
        status=status,
        amount_agorot=amount,
        reason="בדיקה",
        answered_at=None if status == "open" else utc_now(),
        **more,
    )
    db.add(row)
    db.commit()
    return row


def drafted(db, producer_id, total=0, month=date(2027, 3, 1), **more):
    row = BillingStatement(
        producer_id=producer_id,
        month=month,
        status="draft",
        price_list_version=pricing.price_list_on(month).version,
        bookings=0,
        value_agorot=0,
        threshold_agorot=0,
        commission_agorot=total,
        subscription_fee_agorot=0,
        total_agorot=total,
        **more,
    )
    db.add(row)
    db.commit()
    return row


def only_bill(db, who):
    return db.query(BillingPaymentRequest).filter_by(producer_ref=who.producer_id).one()


# ---------- the account ----------


def test_what_was_given_back_is_of_this_month_and_was_accepted(db, owner, open_bills):  # noqa: F811
    other = neighbour(db)
    close_march(db, owner, open_bills)
    mine, theirs = statement(db, owner), statement(db, other)
    adjust(db, mine, "refund", -700)
    adjust(db, mine, "refund", -300, status="rejected")
    adjust(db, theirs, "refund", -900)
    assert billing_account.given_back(db, mine) == 700


def test_a_subscription_of_one_business_does_not_mean_another_was_billed(db, owner):  # noqa: F811
    other = billed(db, name="משק שכן", email="neighbour@farm.co.il")
    approve(db, other.producer_id, "monthly", APRIL)
    assert billing_account.was_billed(db, other.producer_id)
    assert not billing_account.was_billed(db, owner.producer_id)


def test_a_credit_about_a_charged_month_is_not_taken_for_its_charge(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    month = statement(db, owner)
    row, new = billing_account.add_account_entry(
        db, month, kind="credit", source=str(month.id), amount=-100
    )
    assert (row.kind, new) == ("credit", True)
    assert owes(db, owner) == 4900


# ---------- the email of a bill, and its reminder ----------


@pytest.fixture
def two_bills(db, owner, today, monkeypatch):  # noqa: F811
    """Two businesses with an open bill, and what the emails were given."""
    other = neighbour(db)
    close_march(db, owner, today)
    post = {"sent": [], "answer": "sent"}

    def words(kind):
        return lambda facts: (kind, f"{facts.business} {facts.amount_agorot}")

    def send(to, subject, body, *, kind, test_cause):
        post["sent"].append((to, subject, body, kind))
        return post["answer"]

    monkeypatch.setattr(billing_bills, "BILL_WORDS", words("bill"))
    monkeypatch.setattr(billing_bills, "REMINDER_WORDS", words("reminder"))
    monkeypatch.setattr(billing_bills, "send_email_result", send)
    post["other"] = other
    return post


def test_every_bill_and_every_reminder_leaves_once_and_is_counted(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    two_bills,
):
    assert billing_bills.send_bills(db) == 2
    assert billing_bills.send_bills(db) == 0
    assert sorted(two_bills["sent"]) == [
        ("neighbour@farm.co.il", "bill", "משק שכן 5000", "billing_bill"),
        ("owner@farm.co.il", "bill", "משק הדגן 5000", "billing_bill"),
    ]
    two_bills["sent"].clear()
    today(REMINDED)
    assert billing_bills.send_reminders(db) == 2
    assert billing_bills.send_reminders(db) == 0
    assert sorted(two_bills["sent"]) == [
        (
            "neighbour@farm.co.il",
            "reminder",
            "משק שכן 5000",
            "billing_bill_reminder",
        ),
        (
            "owner@farm.co.il",
            "reminder",
            "משק הדגן 5000",
            "billing_bill_reminder",
        ),
    ]


def test_an_email_that_did_not_leave_is_not_counted_and_is_tried_again(
    db,
    today,  # noqa: F811
    two_bills,
):
    two_bills["answer"] = "failed"
    assert billing_bills.send_bills(db) == 0
    two_bills["answer"] = "sent"
    assert billing_bills.send_bills(db) == 2
    today(REMINDED)
    two_bills["answer"] = "failed"
    assert billing_bills.send_reminders(db) == 0
    two_bills["answer"] = "sent"
    assert billing_bills.send_reminders(db) == 2


def test_an_email_that_came_back_waits_and_the_others_still_leave(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    two_bills,
):
    bill = only_bill(db, owner)
    bill.undelivered_at, bill.bounces = utc_now(), 1
    db.commit()
    assert billing_bills.send_bills(db) == 1
    bill.undelivered_at = None
    db.commit()
    assert billing_bills.send_bills(db) == 1
    today(REMINDED)
    bill.undelivered_at = utc_now()
    db.commit()
    assert billing_bills.send_reminders(db) == 1


def test_with_the_payments_closed_no_bill_and_no_reminder_leaves(
    db,
    today,  # noqa: F811
    two_bills,
    monkeypatch,
):
    monkeypatch.setattr(pricing, "PAYMENT_REQUESTS_OPEN", False)
    assert billing_bills.send_bills(db) == 0
    monkeypatch.setattr(pricing, "PAYMENT_REQUESTS_OPEN", True)
    billing_bills.send_bills(db)
    two_bills["sent"].clear()
    today(REMINDED)
    monkeypatch.setattr(pricing, "PAYMENT_REQUESTS_OPEN", False)
    assert billing_bills.send_reminders(db) == 0
    assert two_bills["sent"] == []


def test_a_bill_that_changed_before_its_turn_is_not_sent(db, owner, two_bills):  # noqa: F811
    """The list is read first; by its turn another run may have dealt with it."""
    bill = only_bill(db, owner)
    bill.status = "cancelled"
    assert billing_bills._send_bill(db, bill) is False
    bill.status, bill.sent_at, bill.due_on = "open", utc_now(), DUE_ON
    assert billing_bills._send_bill(db, bill) is False
    bill.reminded_on = REMINDED
    assert billing_bills._send_reminder(db, bill) is False
    assert two_bills["sent"] == []


# ---------- payments ----------


def test_a_reference_written_again_after_it_was_taken_back_gets_its_own_row(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    written = []
    for _ in range(3):
        row, new = pay(db, owner, 1000)
        assert new
        written.append(row.source)
        billing_payments.reverse_payment(db, row.id)
        db.commit()
    assert written == ["transfer:1", "transfer/2:1", "transfer/3:1"]
    assert owes(db, owner) == 5000


def test_a_payment_keeps_the_day_the_money_came_in(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    row, _ = pay(db, owner, 1000, paid_on=CLOSED_ON - timedelta(days=3))
    assert row.happened_on == CLOSED_ON - timedelta(days=3)


def test_money_that_came_with_no_open_bill_can_be_taken_back(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    pay(db, owner, 5000)
    extra, _ = pay(db, owner, 1000, reference="extra")
    assert extra.request_id is None
    billing_payments.reverse_payment(db, extra.id)
    assert owes(db, owner) == 0


def test_every_change_of_money_holds_the_account_it_is_about(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
    monkeypatch,
):
    """Two changes at once would each read what is owed without the other."""
    close_march(db, owner, open_bills)
    held, hold = [], billing_account.lock_billing
    told, prices_of = [], billing_track.price_list_for
    monkeypatch.setattr(
        billing_account,
        "lock_billing",
        lambda db, ref: (held.append(ref), hold(db, ref))[1],
    )
    monkeypatch.setattr(
        billing_track,
        "price_list_for",
        lambda db, ref, day: (told.append(ref), prices_of(db, ref, day))[1],
    )
    row, _ = pay(db, owner, 1000)
    billing_payments.reverse_payment(db, row.id)
    objection = billing_objection.object_to_bill(db, statement(db, owner), "לא הייתה")
    billing_objection.answer_objection(db, objection, answer="בדקנו")
    assert len(held) >= 6
    assert set(held) == set(told) == {owner.producer_id}


def test_the_last_day_to_pay_is_set_once_and_by_the_business_s_own_bills(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
):
    """Both owe the same sum, and the other one was sent its bill earlier."""
    other = neighbour(db)
    close_march(db, owner, today)
    send_bill(db, other)
    today(CLOSED_ON + timedelta(days=5))
    bill = send_bill(db, owner)
    assert bill.due_on == DUE_ON + timedelta(days=5)
    first_sent = bill.sent_at
    today(CLOSED_ON + timedelta(days=9))
    billing_payments.mark_sent(db, bill)
    assert (bill.sent_at, bill.due_on) == (first_sent, DUE_ON + timedelta(days=5))
    paid = only_bill(db, other)
    paid.status, paid.sent_at, paid.due_on = "paid", None, None
    billing_payments.mark_sent(db, paid)
    assert (paid.sent_at, paid.due_on) == (None, None)


def test_the_bills_that_are_open_are_counted(db, owner, open_bills, monkeypatch):  # noqa: F811
    neighbour(db)
    close_march(db, owner, open_bills)
    assert billing_payments.open_requests(db) == 2
    pay(db, owner, 5000)
    assert billing_payments.open_requests(db) == 1
    monkeypatch.setattr(pricing, "PAYMENT_REQUESTS_OPEN", False)
    assert billing_payments.open_requests(db) == 0


def test_the_accounts_page_shows_who_owes_most_first_with_its_own_day_and_payments(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
):
    other = neighbour(db, 2500)
    close_march(db, owner, today)
    gone = uuid4()  # a business that was deleted, and owes as much as the owner
    db.add(
        BillingAccountEntry(
            producer_id=None,
            producer_ref=gone,
            kind="charge",
            source="an old month",
            amount_agorot=5000,
            happened_on=CLOSED_ON,
        )
    )
    for who in (owner, other):
        send_bill(db, who)
    pay(db, other, 10000, reference="a:b")  # paid in full: no day to pay by
    pay(db, owner, 1000, reference="first")
    second, _ = pay(db, owner, 500, reference="second")
    billing_payments.reverse_payment(db, second.id)
    billing_payments.mark_sent(db, billing_payments.open_request(db, owner.producer_id))
    rows = billing_payments.list_accounts(db)
    assert [
        (row["producer_ref"], row["business"], row["balance_agorot"], row["due_on"])
        for row in rows
    ] == [
        (gone, billing_payments.DELETED_NAME, 5000, None),
        (owner.producer_id, "משק הדגן", 4000, DUE_ON),
        (other.producer_id, "משק שכן", 0, None),
    ]
    assert [
        [(p["reference"], p["amount_agorot"], p["reversed"]) for p in row["payments"]]
        for row in rows
    ] == [[], [("second", 500, True), ("first", 1000, False)], [("a:b", 10000, False)]]


def test_two_that_owe_the_same_are_listed_by_name(db, owner, open_bills):  # noqa: F811
    for name in ("אחו", "תות"):
        who = billed(db, name=name, email=f"{len(name)}{name == 'תות'}@farm.co.il")
        book(db, who, 1500)
    close_march(db, owner, open_bills)
    names = [row["business"] for row in billing_payments.list_accounts(db)]
    assert names == ["אחו", "משק הדגן", "תות"]


# ---------- the debt ----------


def held(db, who):
    found = db.query(billing_debt._objected(true())).filter(
        BillingPaymentRequest.producer_ref == who.producer_id
    )
    return {row[0] for row in found}


def test_an_objection_holds_no_more_than_its_month_was_charged(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    """An earlier month is not paid either; it is not what is objected to."""
    close_march(db, owner, open_bills)
    charge = db.query(BillingAccountEntry).filter_by(kind="charge").one()
    db.add(
        BillingAccountEntry(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="charge",
            source="the month before",
            amount_agorot=5000,
            happened_on=charge.happened_on,
            created_at=charge.created_at - timedelta(days=30),
        )
    )
    db.commit()
    billing_objection.object_to_bill(db, statement(db, owner), "לא הייתה")
    assert held(db, owner) == {5000}


def test_an_objection_to_what_was_overpaid_holds_nothing(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    billing_objection.object_to_bill(db, statement(db, owner), "לא הייתה")
    pay(db, owner, 6000)
    assert held(db, owner) == {0}


def test_only_an_objection_and_only_the_business_s_own_holds_a_bill(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    other = neighbour(db)
    close_march(db, owner, open_bills)
    adjust(db, statement(db, other), "manual", -100)
    assert held(db, other) == {0}
    billing_objection.object_to_bill(db, statement(db, owner), "לא הייתה")
    db.commit()
    assert (held(db, owner), held(db, other)) == ({5000}, {0})


def test_an_objection_holds_a_bill_opened_in_the_moment_of_its_charge(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    close_march(db, owner, open_bills)
    billing_objection.object_to_bill(db, statement(db, owner), "לא הייתה")
    charge = db.query(BillingAccountEntry).filter_by(kind="charge").one()
    only_bill(db, owner).created_at = charge.created_at
    db.commit()
    assert held(db, owner) == {5000}


def test_a_bill_that_was_paid_has_nothing_left_to_pay(db, owner, open_bills):  # noqa: F811
    close_march(db, owner, open_bills)
    bill = only_bill(db, owner)
    pay(db, owner, 5000)
    assert billing_debt.unpaid(db, bill) == 0


def test_every_business_that_is_late_is_reminded_from_the_smallest_debt(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    monkeypatch,
):
    other = neighbour(db)
    close_march(db, owner, today)
    for who in (owner, other):
        send_bill(db, who)
    monkeypatch.setattr(pricing, "DEBT_STOPS_FROM_AGOROT", 5000)
    assert remind(db, today) == 2


def test_payments_and_emails_are_read_by_the_day_they_were_written(db, owner):  # noqa: F811
    """The table gives its rows in any order; the newest is by `created_at`."""
    ref = owner.producer_id
    month = drafted(db, ref, 5000)
    for day in (3, 1, 2):
        at = datetime(2027, 5, day, 9, tzinfo=timezone.utc)
        db.add(
            BillingAccountEntry(
                producer_id=ref,
                producer_ref=ref,
                kind="payment",
                source=f"transfer:{day}",
                amount_agorot=-100,
                happened_on=date(2027, 5, day),
                way="transfer",
                created_at=at,
            )
        )
        db.add(
            BillingPaymentRequest(
                producer_id=ref,
                producer_ref=ref,
                statement_id=month.id,
                status="cancelled",
                amount_agorot=5000,
                charged_through_agorot=5000 * day,
                created_at=at,
                # Only the newest came back.
                undelivered_at=at if day == 3 else None,
            )
        )
        db.commit()
    [account] = billing_payments.list_accounts(db)
    assert [p["reference"] for p in account["payments"]] == ["3", "2", "1"]
    assert billing_mail.businesses_not_reached(db) == {ref}
