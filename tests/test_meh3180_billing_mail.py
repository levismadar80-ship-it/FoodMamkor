"""MEH-3180: a summary, a bill or a reminder whose email came back starts no days.

The days to write to us, the days to pay and the days until orders stop all
start from an email. Each test is a way to run them on one that never arrived,
or to send for ever to an address that does not work.
"""

from datetime import date, datetime, timedelta, timezone

import pytest
from starlette.background import BackgroundTasks

from app import pricing
from app.models.billing_accounts import BillingNotice, BillingStatement
from app.models.billing_payments import BillingPaymentRequest
from app.models.email_events import EmailEvent
from app.services import (
    billing_account,
    billing_bills,
    billing_mail,
    billing_report,
    email_outbox,
)
from app.services import email as email_service
from conftest import auth_header
from test_meh3180_debt_stop import (  # noqa: F401 — fixtures
    CLOSED_ON,
    DUE_ON,
    stopped,
    today,
)
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    BILLED_FROM,
    LAST_DAY,
    SENT_ON,
    admin,
    answer,
    book,
    clock,
    owner,
    report,
    run,
    statement,
    switched_on,
)
from test_meh3180_running_account import days, open_bills, owes  # noqa: F401


@pytest.fixture
def mail(monkeypatch):
    """The real send, up to Resend's own answer: a new id for each email."""
    calls = []

    def resend(payload, *args, **kwargs):
        calls.append(payload)
        return {"id": f"re_{len(calls)}"}

    monkeypatch.setattr(email_service.settings, "resend_api_key", "re_test")
    monkeypatch.setattr(email_service, "_call_resend", resend)
    return calls


@pytest.fixture
def words(monkeypatch):
    """Stand-ins: the real words wait for approval."""

    def of(kind):
        return lambda facts: (kind, f"{facts.business} {facts.amount_agorot}")

    monkeypatch.setattr(billing_bills, "BILL_WORDS", of("bill"))
    monkeypatch.setattr(billing_bills, "REMINDER_WORDS", of("reminder"))


def bounced(db, mail_id, kind="email.bounced"):
    db.add(
        EmailEvent(
            svix_id=f"{kind}-{mail_id}",
            event_type=kind,
            resend_email_id=mail_id,
            created_at=datetime.now(timezone.utc),
        )
    )
    db.commit()


def at(row, column, day):
    """The report came in on `day`: the event is written by the real clock."""
    setattr(row, column, datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc))


def march(db, owner, today):  # noqa: F811
    """Told on 1/4, closed and billed on 16/4: re_1 the summary, re_2 the bill."""
    book(db, owner, 1500)
    today(SENT_ON)
    run()
    today(CLOSED_ON)
    run()
    db.expire_all()
    return db.query(BillingPaymentRequest).one()


# ---------- the summary ----------


def test_a_summary_that_came_back_charges_nothing_and_goes_again(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    clock,  # noqa: F811
    mail,
    monkeypatch,
):
    book(db, owner, 1500)
    run()
    assert statement(db, owner).resend_email_id == "re_1"
    bounced(db, "re_1")
    clock(date(2027, 4, 16))
    run()
    row = statement(db, owner)
    assert (row.status, row.sent_at, row.dispute_until) == ("draft", None, None)
    assert (row.bounces, len(mail)) == (1, 1)  # the wait did not end
    assert billing_account.balance(db, owner.producer_id) == 0

    at(row, "undelivered_at", date(2027, 4, 2))
    db.commit()
    monkeypatch.setattr(
        billing_mail, "utc_now", lambda: datetime(2027, 4, 16, 9, tzinfo=timezone.utc)
    )
    run()
    row = statement(db, owner)
    assert (row.status, row.resend_email_id, len(mail)) == ("sent", "re_2", 2)
    assert row.undelivered_at is None
    assert row.dispute_until >= date(2027, 4, 30)  # its days start again


def test_a_summary_that_came_back_keeps_what_the_admin_took_off(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    mail,
    monkeypatch,
):
    book(db, owner, 1500)
    run()
    row = statement(db, owner)
    billing_report.lower_statement(
        db, row.id, amount=1000, reason="סוכם בטלפון", seen_total=5000
    )
    bounced(db, "re_1")
    billing_mail.take_back_undelivered(db)
    row = db.get(BillingStatement, row.id)
    at(row, "undelivered_at", date(2027, 3, 20))  # the wait is over
    db.commit()
    monkeypatch.setattr(
        billing_mail, "utc_now", lambda: datetime(2027, 4, 1, 9, tzinfo=timezone.utc)
    )
    run()
    row = statement(db, owner)
    assert (row.status, row.adjustment_agorot, row.total_agorot) == (
        "sent",
        -1000,
        4000,
    )


def test_a_bill_and_its_reminder_that_both_came_back_are_both_taken_back(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    mail,
    words,
):
    bill = march(db, owner, today)
    today(date(2027, 5, 2))
    run()
    db.refresh(bill)
    assert bill.reminder_email_id is not None
    bounced(db, bill.resend_email_id)
    bounced(db, bill.reminder_email_id)
    billing_mail.take_back_undelivered(db)
    db.commit()
    db.refresh(bill)
    assert (bill.sent_at, bill.due_on, bill.reminded_on) == (None, None, None)
    assert bill.bounces == 1 and bill.undelivered_at is not None
    # The bill goes again: the old reminder's report is not about it.
    bill.undelivered_at, bill.resend_email_id = None, "re_again"
    db.commit()
    assert billing_mail.take_back_undelivered(db) == 0


def test_a_summary_the_business_answered_was_read(
    client,
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    mail,
):
    event = book(db, owner, 1500)
    run()
    row = statement(db, owner)
    assert report(client, owner, row.id, event.id).status_code == 200
    bounced(db, "re_1")
    assert billing_mail.take_back_undelivered(db) == 1
    db.commit()
    row = statement(db, owner)
    assert (row.status, row.undelivered_at is not None) == ("sent", True)


def test_a_summary_whose_days_ended_is_flagged_and_not_reopened(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    mail,
    monkeypatch,
):
    march(db, owner, today)
    bounced(db, "re_1")
    billing_mail.take_back_undelivered(db)
    db.commit()
    row = statement(db, owner)
    assert (row.status, row.undelivered_at is not None) == ("due", True)
    assert owes(db, owner) == 5000
    assert billing_mail.businesses_not_reached(db) == {owner.producer_id}


# ---------- the bill and the reminder ----------


def test_with_no_approved_words_no_bill_leaves(db, owner, today, mail):  # noqa: F811
    bill = march(db, owner, today)
    assert (bill.sent_at, bill.due_on, len(mail)) == (None, None, 1)
    assert "owner-approves-the-bill-and-reminder-emails" in pricing.SWITCH_ON_BLOCKERS


def test_a_bill_leaves_once_and_its_days_start_then(db, owner, today, mail, words):  # noqa: F811
    bill = march(db, owner, today)
    assert (bill.due_on, bill.resend_email_id) == (DUE_ON, "re_2")
    run()
    assert len(mail) == 2


def test_a_bill_that_came_back_starts_no_days(db, owner, today, mail, words):  # noqa: F811
    bill = march(db, owner, today)
    bounced(db, "re_2")
    today(date(2027, 5, 2))
    run()
    db.refresh(bill)
    assert (bill.sent_at, bill.due_on, bill.bounces) == (None, None, 1)
    today(date(2027, 12, 1))
    assert stopped(db, owner) is False


def test_a_reminder_goes_once_and_one_that_came_back_does_not_count(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    mail,
    words,
):
    bill = march(db, owner, today)
    today(date(2027, 5, 2))
    run()
    run()
    db.refresh(bill)
    assert (bill.reminded_on, len(mail)) == (date(2027, 5, 2), 3)
    bounced(db, "re_3")
    today(date(2027, 5, 17))
    run()
    db.refresh(bill)
    assert (bill.reminded_on, bill.due_on) == (None, DUE_ON)
    assert stopped(db, owner) is False


@pytest.mark.parametrize(
    "bounces, days_waited, goes",
    [(1, 6, False), (1, 7, True), (2, 13, False), (2, 14, True), (9, 224, True)],
)
def test_each_time_an_email_comes_back_the_wait_doubles(bounces, days_waited, goes):
    now = datetime(2027, 4, 1, tzinfo=timezone.utc)
    row = BillingPaymentRequest(
        bounces=bounces, undelivered_at=now - timedelta(days=days_waited)
    )
    assert billing_mail.may_send(row, now) is goes


# ---------- when Resend cannot tell us ----------


def test_with_no_webhook_nothing_that_starts_days_leaves(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    today,  # noqa: F811
    mail,
    words,
    monkeypatch,
):
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", None)
    db.query(BillingNotice).delete()
    db.commit()
    refused = client.post(
        f"/admin/producers/{owner.producer_id}/billing/notice",
        headers=auth_header(admin),
    )
    assert refused.status_code == 409, refused.text
    book(db, owner, 1500)
    today(SENT_ON)
    run()
    assert mail == []


# ---------- the last summary of a business that left ----------


def test_the_report_finds_the_last_summary_of_a_deleted_business(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
    mail,
    monkeypatch,
):
    from app.services import user_deletion

    ref = owner.producer_id
    book(db, owner, 1500)
    today(SENT_ON)
    monkeypatch.setattr("app.services.billing_closing.israel_today", lambda: SENT_ON)
    later = BackgroundTasks()
    user_deletion._delete_own_producer(db, owner, ref, later)
    db.commit()
    email_outbox.dispatch_due(db)
    db.expire_all()
    row = (
        db.query(BillingStatement).filter_by(producer_ref=ref, month=BILLED_FROM).one()
    )
    assert (row.status, row.resend_email_id) == ("sent", "re_1")
