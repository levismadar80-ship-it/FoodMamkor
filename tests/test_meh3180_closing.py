"""MEH-3180: the last summary of a business that deletes its page.

Whatever was booked and not summed up yet is told on the way out and closed
after the days to report, like any month. Without it the delete would leave the
month unwritten: nobody told, nothing charged. A failure never keeps the owner
from deleting.
"""

from datetime import date

import pytest
from fastapi import BackgroundTasks
from sqlalchemy import event

from app import pricing
from app.database import SessionLocal, engine
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.routers import admin as admin_router
from app.services import business_delete
from app.services import (
    billing_account,
    billing_closing,
    billing_month,
    billing_objection,
    billing_report,
    email_outbox,
)
from app.utils.clock import utc_now
from conftest import auth_header
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    BILLED_FROM,
    admin,
    billed,
    book,
    clock,
    mail,
    owner,
    report,
    run,
    switched_on,
)
from test_meh3180_running_account import days, entries  # noqa: F401


@pytest.fixture
def mid_april(switched_on, days, mail, monkeypatch):  # noqa: F811
    def queue_sends(to, subject, body, *, kind, **kwargs):
        if kind != email_outbox.LAST_MONTH_KIND:
            return "sent"
        mail["sent"].append((to, subject, body))
        return mail["answer"]

    monkeypatch.setattr(email_outbox.email_service, "send_email_result", queue_sends)
    days(date(2027, 4, 11))
    monkeypatch.setattr(billing_closing, "israel_today", lambda: date(2027, 4, 11))
    return days


def rows_of(db, ref):
    db.expire_all()
    found = db.query(BillingStatement).filter_by(producer_ref=ref)
    return [(s.month, s.status, s.total_agorot) for s in found.order_by("month")]


def delete_page(client, admin, producer_id):  # noqa: F811
    done = client.delete(f"/admin/producers/{producer_id}", headers=auth_header(admin))
    assert done.status_code in (200, 204), done.text
    leave()


def leave():
    """The mail queue's next round, as the worker runs it."""
    db = SessionLocal()
    try:
        email_outbox.dispatch_due(db)
    finally:
        db.close()


def test_leaving_in_the_middle_of_a_month_sums_up_every_open_month(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    ref = owner.producer_id
    book(db, owner, 1500, day=date(2027, 3, 10))
    book(db, owner, 900, day=date(2027, 4, 5))
    delete_page(client, admin, ref)
    assert db.get(Producer, ref) is None
    assert rows_of(db, ref) == [
        (BILLED_FROM, "sent", 5000),
        (date(2027, 4, 1), "sent", 2000),
    ]
    assert [to for to, _, _ in mail["sent"]] == ["owner@farm.co.il"] * 2
    # There is no screen left to send it to.
    assert not any("/producer/dashboard" in body for _, _, body in mail["sent"])
    # After the days to report it closes and is charged, with no page behind it.
    mid_april(date(2027, 4, 26))
    run()
    assert rows_of(db, ref) == [
        (BILLED_FROM, "due", 5000),
        (date(2027, 4, 1), "due", 2000),
    ]
    assert billing_account.balance(db, ref) == 7000


def test_a_summary_that_was_sent_already_is_not_sent_again(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    ref = owner.producer_id
    book(db, owner, 1500)
    run()
    assert len(mail["sent"]) == 1
    delete_page(client, admin, ref)
    assert len(mail["sent"]) == 1
    assert rows_of(db, ref)[0] == (BILLED_FROM, "sent", 5000)


def test_a_business_that_leaves_under_the_smallest_charge_is_sent_nothing(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    """§4 «small»: what is waiting to reach 20 ₪ is not collected on leaving."""
    ref = owner.producer_id
    book(db, owner, 800)  # 15 ₪
    delete_page(client, admin, ref)
    assert mail["sent"] == []
    mid_april(date(2027, 5, 20))
    run()
    assert billing_account.balance(db, ref) == 0


def test_small_months_that_together_reach_it_are_told(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    ref = owner.producer_id
    book(db, owner, 800)
    book(db, owner, 700, day=date(2027, 4, 5))
    delete_page(client, admin, ref)
    assert [total for _, _, total in rows_of(db, ref)] == [1500, 1000]
    assert len(mail["sent"]) == 2


def test_a_summary_that_did_not_leave_is_never_charged(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    ref = owner.producer_id
    mail["answer"] = "failed"
    book(db, owner, 1500)
    delete_page(client, admin, ref)
    mid_april(date(2027, 5, 20))
    run()
    assert billing_account.balance(db, ref) == 0


def test_a_failure_never_stops_the_delete(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    monkeypatch,
):
    ref = owner.producer_id
    book(db, owner, 1500)

    def broken(*args, **kwargs):
        raise RuntimeError("no summary")

    monkeypatch.setattr(billing_month, "write_missing", broken)
    caught = []
    monkeypatch.setattr(
        billing_closing, "capture_background_exception", lambda e, **k: caught.append(e)
    )
    delete_page(client, admin, ref)
    assert db.get(Producer, ref) is None
    assert rows_of(db, ref) == [] and len(caught) == 1


def test_an_owner_who_deletes_its_own_account_is_told_too(
    client,
    db,
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    from app.services import user_deletion

    ref = owner.producer_id
    book(db, owner, 1500)
    later = BackgroundTasks()
    user_deletion._delete_own_producer(db, owner, owner.producer_id, later)
    db.commit()
    leave()
    assert rows_of(db, ref)[0] == (BILLED_FROM, "sent", 5000)
    assert [to for to, _, _ in mail["sent"]] == ["owner@farm.co.il"]


def test_while_the_notices_are_off_nothing_is_written(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mail,  # noqa: F811
):
    assert pricing.BILLING_NOTICES_OPEN is False
    ref = owner.producer_id
    book(db, owner, 1500)
    delete_page(client, admin, ref)
    assert (rows_of(db, ref), mail["sent"]) == ([], [])
    assert entries(db, type("Gone", (), {"producer_id": ref})) == []


def test_the_summary_leaves_only_after_the_delete_is_committed(
    db,
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    from app.services import user_deletion

    ref = owner.producer_id
    book(db, owner, 1500)
    db.commit()
    later = BackgroundTasks()
    user_deletion._delete_own_producer(db, owner, ref, later)
    db.rollback()  # the delete failed after all
    leave()
    assert mail["sent"] == []
    assert db.get(Producer, ref) is not None


def test_a_report_nobody_answered_does_not_hold_the_month_of_a_deleted_page(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    ref = owner.producer_id
    book(db, owner, 1500)
    disputed = book(db, owner, 400, day=date(2027, 3, 12))
    run()
    [row] = db.query(BillingStatement).filter_by(producer_ref=ref)
    assert report(client, owner, row.id, disputed.id).status_code == 200
    delete_page(client, admin, ref)
    mid_april(date(2027, 5, 20))
    run()
    assert rows_of(db, ref)[0] == (BILLED_FROM, "due", 5000)
    assert billing_account.balance(db, ref) == 5000


@pytest.mark.parametrize("closed", [False, True], ids=["told", "charged"])
def test_leaving_under_the_smallest_charge_forgives_what_was_told_or_charged(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
    closed,
):
    ref = owner.producer_id
    book(db, owner, 800)  # 15 ₪
    run()
    if closed:
        mid_april(date(2027, 4, 26))
        run()
        assert billing_account.balance(db, ref) == 1500
    delete_page(client, admin, ref)
    mid_april(date(2027, 5, 20))
    run()
    assert billing_account.balance(db, ref) == 0


@pytest.fixture
def forgiven(client, db, admin, owner, mid_april, mail):  # noqa: F811
    """March of a business that never paid: 50 ₪ were charged, it objected, the
    admin took off 35 ₪, and leaving forgave the 15 ₪ that were left."""
    ref = owner.producer_id
    book(db, owner, 1500)
    run()
    mid_april(date(2027, 4, 26))
    run()
    month = db.query(BillingStatement).filter_by(producer_ref=ref, status="due").one()
    objection = BillingAdjustment(
        producer_id=ref,
        producer_ref=ref,
        statement_id=month.id,
        kind="objection",
        reason="לא הזמינו אצלי",
    )
    db.add(objection)
    db.commit()
    billing_report.lower_statement(
        db, month.id, amount=3500, reason="סיכמנו כך", seen_total=5000
    )
    delete_page(client, admin, ref)
    assert billing_account.balance(db, ref) == 0
    return month, objection


# Found by tests/test_billing_sequences.py: 10 ₪ stayed in favour of a business
# that never paid anything.
def test_what_was_forgiven_is_not_given_back_as_money(db, forgiven):
    month, _ = forgiven
    ref = month.producer_ref
    with pytest.raises(billing_report.ReportRefused, match="billing_lower_too_much"):
        billing_report.lower_statement(
            db, month.id, amount=1000, reason="סיכמנו כך", seen_total=1500
        )
    db.rollback()
    assert billing_account.balance(db, ref) == 0


def test_an_objection_after_leaving_gives_no_money_back_either(db, forgiven):
    month, objection = forgiven
    with pytest.raises(billing_objection.ObjectionRefused, match="objection_answer"):
        billing_objection.answer_objection(
            db, objection, answer="צודקים", lower_by=1000, about_no_booking=True
        )
    db.rollback()
    billing_objection.answer_objection(db, objection, answer="בדקנו")
    db.commit()
    assert objection.status == "rejected"
    assert billing_account.balance(db, month.producer_ref) == 0


def test_leaving_with_a_credit_forgives_only_what_is_left_after_it(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    """50 ₪ in its favour and a month of 60 ₪: 10 ₪ is forgiven, not 60 ₪."""
    ref = owner.producer_id
    book(db, owner, 1700)
    run()
    told = db.query(BillingStatement).filter_by(producer_ref=ref).one()
    billing_account.add_account_entry(db, told, kind="credit", source="over", amount=-5000)
    db.commit()
    delete_page(client, admin, ref)
    mid_april(date(2027, 5, 20))
    run()
    assert billing_account.balance(db, ref) == 0


def test_a_credit_pays_for_the_month_nobody_was_told_about_yet(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    """50 ₪ in its favour, and the running month is 60 ₪. The owner is told of
    50 ₪, and the credit pays it; it does not stay beside a forgiven month."""
    ref = owner.producer_id
    book(db, owner, 1)  # so March is summed up, and there is a row to credit
    run()
    first = db.query(BillingStatement).filter_by(producer_ref=ref).one()
    billing_account.add_account_entry(db, first, kind="credit", source="over", amount=-5000)
    db.commit()
    book(db, owner, 1700, day=date(2027, 4, 5))
    mail["sent"].clear()
    delete_page(client, admin, ref)
    assert len(mail["sent"]) == 1
    assert rows_of(db, ref)[-1] == (date(2027, 4, 1), "sent", 5000)
    mid_april(date(2027, 5, 20))
    run()
    assert billing_account.balance(db, ref) == 0


def test_the_delete_locks_the_account_then_the_summary_then_the_bookings(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    monkeypatch,
):
    """The order an admin's answer to a report takes them in. The other way
    round Postgres stops one of the two, and a stopped delete has no last
    summary."""
    book(db, owner, 1500)
    run()
    took = []

    def note(_conn, _cursor, sql, *_):
        for table in ("business_billing", "billing_statements"):
            if "FOR UPDATE" in sql and f"FROM {table}" in sql:
                took.append(table)

    called = user_deletion_order(monkeypatch, took)
    event.listen(engine, "before_cursor_execute", note)
    try:
        delete_page(client, admin, owner.producer_id)
    finally:
        event.remove(engine, "before_cursor_execute", note)
    assert called == ["delist"]
    assert took[:3] == ["business_billing", "billing_statements", "delist"]


def user_deletion_order(monkeypatch, took):
    """Notes when the delete starts to cancel bookings."""
    called = []
    delist = business_delete.delist_business

    def noted(*args, **kwargs):
        called.append("delist")
        took.append("delist")
        return delist(*args, **kwargs)

    monkeypatch.setattr(business_delete, "delist_business", noted)
    return called


def test_the_last_summary_waits_in_the_queue_and_its_days_begin_when_it_leaves(
    client,
    db,
    admin,  # noqa: F811
    owner,  # noqa: F811
    mid_april,
    mail,  # noqa: F811
):
    ref = owner.producer_id
    book(db, owner, 1500)
    mail["answer"] = "failed"  # a round of the queue that did not manage
    delete_page(client, admin, ref)
    assert rows_of(db, ref)[0] == (BILLED_FROM, "draft", 5000)
    mail["answer"] = "sent"
    mid_april(date(2027, 4, 13))
    db.query(EmailOutbox).update({"send_after": utc_now()})
    db.commit()
    leave()
    march = db.query(BillingStatement).filter_by(producer_ref=ref, month=BILLED_FROM)
    row = march.one()
    db.refresh(row)
    assert (row.status, row.dispute_until) == ("sent", date(2027, 4, 27))
