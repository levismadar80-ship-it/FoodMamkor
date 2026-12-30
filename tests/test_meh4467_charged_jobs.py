"""MEH-4467: the daily runs about the charge, when something goes wrong.

Each test here fails on a planted fault (mutmut) that every other billing test
let through. The rules: a failure of one business is reported under the name of
the step it happened in, a row somebody else holds waits for the next run
instead of holding it up, and the two runs are set for the hour they were
planned for.
"""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy import text

from app import pricing
from app.database import SessionLocal
from app.models.billing import BusinessBilling
from app.models.models import Producer
from app.models.product_orders import ProductOrder
from app.services import (
    billing_bills,
    billing_closing,
    billing_ledger,
    billing_month,
    billing_notice,
    billing_payments,
    billing_price_change,
    billing_provider,
    billing_report,
    billing_track,
    billing_unmarked_orders,
)
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    LAST_DAY,
    book,
    clock,
    mail,
    owner,
    run,
    sent,
    statement,
    switched_on,
)
from test_meh3180_payment_link import bill, company  # noqa: F401 — fixtures
from test_meh3180_price_change import NEW
from test_meh3180_running_account import days, open_bills  # noqa: F401
from test_meh4467_charged_money import drafted

BOOM = RuntimeError("boom")


def fails(*_, **__):
    raise BOOM


@pytest.fixture
def reported(monkeypatch):
    """(what went wrong, under which name), as Sentry gets them."""
    seen = []
    for module in (
        billing_bills,
        billing_closing,
        billing_ledger,
        billing_month,
        billing_notice,
        billing_payments,
        billing_price_change,
        billing_provider,
        billing_unmarked_orders,
    ):
        monkeypatch.setattr(
            module,
            "capture_background_exception",
            lambda exc, *, task: seen.append((exc, task)),
        )
    return seen


# ---------- a step that fails says which one it was ----------


def _write(db, who, monkeypatch):
    monkeypatch.setattr(billing_month, "write_missing", fails)
    return billing_month.write_statements(db)


def _send(db, who, monkeypatch):
    drafted(db, who.producer_id, 5000)
    monkeypatch.setattr(billing_month, "_send_statement", fails)
    return billing_month.send_summaries(db)


def _close(db, who, monkeypatch):
    book(db, who, 1500)
    run()
    monkeypatch.setattr(
        billing_month, "israel_today", lambda: LAST_DAY + timedelta(days=1)
    )
    monkeypatch.setattr(billing_month, "drop_cancelled", fails)
    return billing_month.close_summaries(db)


def _credit(db, who, monkeypatch):
    booked = book(db, who, 1500)
    run()
    month = statement(db, who)
    month.status = "due"
    booked = db.merge(booked)
    booked.status, booked.voided_at = "voided", month.sent_at
    db.commit()
    monkeypatch.setattr(billing_month, "_credit_statement", fails)
    return billing_month.credit_cancelled(db)


def _last(db, who, monkeypatch):
    drafted(db, None, 5000, producer_ref=uuid4())
    monkeypatch.setattr(billing_closing, "_send_last", fails)
    return billing_closing.send_last_summaries(db)


def _leave(db, who, monkeypatch):
    monkeypatch.setattr(billing_closing, "_close_months", fails)
    billing_closing.close_account(db, db.get(type(who.producer), who.producer_id))
    return 0


def _bills(db, who, monkeypatch):
    return billing_bills._for_each_bill(
        db, [uuid4()], fails
    ) or billing_bills._for_each_bill(db, ["not an id"], fails)


def _open(db, who, monkeypatch):
    monkeypatch.setattr(pricing, "payments_are_open", lambda: True)
    book(db, who, 1500)
    run()
    month = statement(db, who)
    billing_payments.billing_account.charge(db, month)
    db.commit()
    monkeypatch.setattr(billing_payments, "refresh_request", fails)
    return billing_payments.open_requests(db)


def _notice_end(db, who, monkeypatch):
    db.get(BusinessBilling, who.producer_id).state = "notice"
    db.commit()
    monkeypatch.setattr(billing_notice, "israel_today", lambda: date(2027, 3, 1))
    monkeypatch.setattr(billing_track, "end_notice", fails)
    return billing_notice.end_due_notices(db)


def _joiner_end(db, who, monkeypatch):
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", None)
    monkeypatch.setattr(billing_notice, "_months_are_over", fails)
    return billing_notice.send_joiner_end_notices(db)


def _price(db, who, monkeypatch):
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, NEW)
    monkeypatch.setattr(pricing, "PRICE_CHANGES_TO_ANNOUNCE", (3,))
    monkeypatch.setattr(billing_price_change, "_tell", fails)
    return billing_price_change.send_price_change_notices(db)


def _unmarked(db, who, monkeypatch):
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", True)
    monkeypatch.setattr(billing_unmarked_orders, "_follow_up", fails)
    return sum(billing_unmarked_orders.follow_up_unmarked_orders(db))


def _whole_unmarked(db, who, monkeypatch):
    monkeypatch.setattr(billing_unmarked_orders, "follow_up_unmarked_orders", fails)
    run()
    return 0


def _moved(db, who, monkeypatch):
    monkeypatch.setattr(billing_ledger, "_item_column", fails)
    item = SimpleNamespace(id=uuid4(), event_date=date(2027, 4, 1))
    billing_ledger.item_moved(db, item, kind="event_registration", was=date(2027, 3, 1))
    return 0


def _held(db, who, monkeypatch):
    monkeypatch.setattr(billing_ledger, "_item_column", fails)
    billing_ledger.item_held(db, SimpleNamespace(id=uuid4()), kind="event_registration")
    return 0


def _back(db, who, monkeypatch):
    booked = book(db, who, 1500)
    monkeypatch.setattr(billing_ledger, "_month_is_closed", fails)
    billing_ledger.take_back(db, "product_order", booked.source_id)
    return 0


STEPS = {
    "billing_month.write": _write,
    "billing_month.send": _send,
    "billing_month.close": _close,
    "billing_month.credit": _credit,
    "billing_closing.send": _last,
    "billing_closing": _leave,
    "billing_payments.open": _open,
    "billing_notice.end": _notice_end,
    "billing_notice.joiner_end": _joiner_end,
    "billing_notice.price_change": _price,
    "billing_unmarked_orders": _unmarked,
    "billing_ledger.item_moved": _moved,
    "billing_ledger.item_held": _held,
    "billing_ledger.take_back": _back,
}


@pytest.mark.parametrize(
    ("task", "step"),
    [*STEPS.items(), ("billing_unmarked_orders", _whole_unmarked)],
)
def test_a_step_that_fails_is_reported_by_its_name(  # noqa: PLR0913
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    reported,
    monkeypatch,
    task,
    step,
):
    assert step(db, owner, monkeypatch) == 0
    assert reported == [(BOOM, task)]


def test_a_bill_or_a_link_that_fails_is_reported_by_its_name(
    db,
    bill,  # noqa: F811
    company,  # noqa: F811
    reported,
    monkeypatch,
):
    assert billing_bills._for_each_bill(db, [bill.id], fails) == 0
    bill.status, bill.provider = "cancelled", "fake"
    bill.pay_url, bill.provider_ref = "https://a", "L-1"
    db.commit()
    monkeypatch.setattr(company, "close_link", fails)
    assert billing_provider.close_old_links(db) == 0
    assert reported == [
        (BOOM, "billing_bills"),
        (BOOM, "billing_provider.close_link"),
    ]


# ---------- a row somebody else holds ----------


@pytest.fixture
def held(db):
    """Another connection holds the row until the test ends."""
    others = []

    def hold(row):
        other = SessionLocal()
        others.append(other)
        model = type(row)
        other.query(model).filter(model.id == row.id).with_for_update().one()
        # A wait instead of a skip fails at once, and does not hang the test.
        db.execute(text("SET LOCAL lock_timeout = '300ms'"))
        return row.id

    yield hold
    for other in others:
        other.close()


def test_a_bill_or_a_link_that_is_held_waits_for_the_next_run(db, bill, company, held):  # noqa: F811
    bill.status, bill.provider = "cancelled", "fake"
    bill.pay_url, bill.provider_ref = "https://a", "L-1"
    db.commit()
    bill_id = held(bill)
    assert billing_bills._locked(db, bill_id) is None
    assert billing_provider._old_link(db, bill_id) is None


@pytest.mark.parametrize("deleted", [False, True])
def test_a_summary_that_is_held_waits_for_the_next_run(db, owner, held, deleted):  # noqa: F811
    ref = owner.producer_id
    month = drafted(db, None if deleted else ref, 5000, producer_ref=ref)
    month_id = held(month)
    send = billing_closing._send_last if deleted else billing_month._send_statement
    assert send(db, month_id) is False


def test_a_month_that_is_held_is_closed_by_the_next_run(db, sent, held, monkeypatch):  # noqa: F811
    month, _ = sent
    monkeypatch.setattr(
        billing_month, "israel_today", lambda: LAST_DAY + timedelta(days=1)
    )
    held(month)
    assert billing_month.close_summaries(db) == 0


def test_an_order_the_owner_is_marking_now_is_not_counted(db, held):
    from tests.test_meh3263_order_route import Shop, stored_order

    order_id = held(stored_order(db, Shop(db), "confirmed"))
    assert billing_unmarked_orders._locked_row(db, ProductOrder, order_id) is None


# ---------- when the two runs are set for ----------


@pytest.mark.parametrize(
    ("module", "register", "job", "job_id"),
    [
        (
            billing_month,
            billing_month.register_billing_month,
            "run_billing_month_job",
            "meh_3180_billing_month_daily",
        ),
        (
            billing_notice,
            billing_notice.register_billing_notice,
            "run_billing_notice_job",
            "meh_3180_billing_notice_daily",
        ),
    ],
)
def test_a_daily_run_is_planned_once_in_israel_time(module, register, job, job_id):
    planned = []
    register(SimpleNamespace(add_job=lambda *a, **kw: planned.append((a, kw))))
    [((run_, trigger), options)] = planned
    assert run_ is getattr(module, job)
    assert options == {
        "id": job_id,
        "replace_existing": True,
        "max_instances": 1,
        "coalesce": True,
        "misfire_grace_time": 3000,
    }
    name = "MONTH" if module is billing_month else "NOTICE"
    cron = getattr(module, f"BILLING_{name}_CRON")
    wanted = CronTrigger.from_crontab(cron, timezone="Asia/Jerusalem")
    now = datetime(2027, 4, 11, tzinfo=timezone.utc)
    assert trigger.get_next_fire_time(None, now) == wanted.get_next_fire_time(None, now)
    assert str(trigger.timezone) == "Asia/Jerusalem"


def is_free(db, row):
    """Could another connection change this row now, before we are done?"""
    model = type(row)
    key = [
        column == getattr(row, column.name) for column in model.__table__.primary_key
    ]
    with SessionLocal() as other:
        same = other.query(model).filter(*key)
        return same.with_for_update(skip_locked=True).first() is not None


@pytest.mark.parametrize("lock", [False, True])
def test_a_summary_is_held_only_for_the_one_who_changes_it(db, sent, lock):  # noqa: F811
    month, _ = sent
    kwargs = {"lock": True} if lock else {}
    found = billing_report.own_statement(db, month.producer_id, month.id, **kwargs)
    assert found.id == month.id
    assert is_free(db, month) is not lock


def test_a_business_that_changes_its_state_is_held_from_the_read(db, owner):  # noqa: F811
    """Before the change is written, so two changes at once can't cross."""
    account = db.get(BusinessBilling, owner.producer_id)
    assert is_free(db, account)
    billing_track.move_state(db, owner.producer_id, "stopped", "x", 1)
    assert not is_free(db, account)


def test_a_notice_that_ends_is_held_until_its_answer_is_read(db, owner):  # noqa: F811
    notice = billing_track.last_notice(db, owner.producer_id)
    assert is_free(db, notice)
    billing_track.end_notice(db, notice, db.get(Producer, owner.producer_id))
    assert not is_free(db, notice)
