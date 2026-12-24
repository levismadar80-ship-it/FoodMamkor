"""MEH-3180: a confirmed order the business never marked.

Sapir, 24/12/2026: the business is reminded, and two days later the order is
counted; it can still be marked or reported. Each test is that promise, or a
way to charge a business for an order nobody asked it about.
"""

from datetime import UTC, date, datetime, timedelta

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingNotice,
    BillingStatement,
)
from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProductOrderEvent
from app.services import billing_report
from app.services import billing_unmarked_orders as unmarked
from app.services import product_order_actions as actions
from app.services.product_order_state import Actor
from _test_meh3263_order_route__common import Shop, stored_order

# Monday. An order of Sunday afternoon, and the daily run at 09:20 Israel.
RUN = datetime(2027, 4, 12, 6, 20, tzinfo=UTC)
ENDED = datetime(2027, 4, 11, 13, tzinfo=UTC)
BUSINESS = Actor("business")
SHIPPED = pricing.UNMARKED_ORDERS_COUNT  # before the fixture turns it on


@pytest.fixture(autouse=True)
def switched_on(monkeypatch):
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", True)


def charged_shop(db, state="active"):
    shop = Shop(db)
    shop.owner.email_verified = True
    db.add(BusinessBilling(producer_id=shop.producer.id, state=state))
    db.add(
        BillingNotice(
            producer_id=shop.producer.id,
            kind="start",
            price_list_version=2,
            sent_at=datetime(2026, 12, 30, tzinfo=UTC),
            ends_on=date(2027, 2, 28),
        )
    )
    db.commit()
    return shop


@pytest.fixture
def shop(db):
    return charged_shop(db)


def past_order(db, shop, ended=ENDED, status="confirmed", **over):
    return stored_order(
        db, shop, status, slot_start=ended - timedelta(hours=1), slot_end=ended, **over
    )


@pytest.fixture
def run(db, monkeypatch):
    """The daily run at `at`; the mail leaves unless told otherwise."""

    def at_time(at=RUN, outcome="sent"):
        monkeypatch.setattr(unmarked, "utc_now", lambda: at)
        before = {i for (i,) in db.query(EmailOutbox.id)}
        result = unmarked.follow_up_unmarked_orders(db)
        for row in db.query(EmailOutbox):
            if row.id not in before:
                row.created_at = at
                row.outcome = outcome
                row.sent_at = at if outcome == "sent" else None
        db.commit()
        return result

    return at_time


def counted(db):
    db.expire_all()
    return {r.source_id for r in db.query(BillableEvent) if r.status == "counted"}


def test_reminded_first_and_counted_two_days_later(db, shop, run):
    order = past_order(db, shop, final_total_agorot=8000)
    assert run() == (1, 0)
    assert run(RUN + timedelta(days=1)) == (0, 0)
    assert counted(db) == set()
    assert run(RUN + timedelta(days=2)) == (0, 1)
    (row,) = db.query(BillableEvent).all()
    assert (row.source_id, row.base_amount_agorot) == (order.id, 8000)
    db.refresh(order)
    assert order.status == "confirmed"  # the business can still mark it
    assert run(RUN + timedelta(days=3)) == (0, 0)


def test_the_email_says_which_orders_and_until_when(db, shop, run):
    past_order(db, shop)
    past_order(db, shop, ended=ENDED + timedelta(hours=1))
    past_order(db, shop, ended=ENDED - timedelta(days=1))
    run()
    (mail,) = db.query(EmailOutbox).all()
    assert mail.to_email == shop.owner.email
    assert mail.subject == "מהמקור: 3 הזמנות מחכות לסימון"
    assert "- 10/04/2027: הזמנה אחת\n- 11/04/2027: שתי הזמנות\n" in mail.body
    assert "14/04/2027 בשעה 09:20" in mail.body
    assert "דנה" not in mail.body  # no customer is named


def test_one_order_reads_in_the_singular(db, shop, run):
    past_order(db, shop)
    run()
    (mail,) = db.query(EmailOutbox).all()
    assert mail.subject == "מהמקור: הזמנה אחת מחכה לסימון"
    assert "המועד של הזמנה אחת עבר, והיא עוד לא סומנה:" in mail.body


def test_shabbat_does_not_eat_the_two_days(db, shop, run):
    friday = datetime(2027, 4, 16, 6, 20, tzinfo=UTC)
    past_order(db, shop, ended=friday - timedelta(hours=12))
    run(friday)
    assert run(friday + timedelta(days=2)) == (0, 0)  # Sunday
    assert run(friday + timedelta(days=3)) == (0, 0)  # Monday, 48 hours not over
    assert run(friday + timedelta(days=4)) == (0, 1)


@pytest.mark.parametrize("outcome", ["skipped", "failed"])
def test_an_email_that_did_not_leave_counts_nothing_and_is_written_again(
    db, shop, run, outcome
):
    past_order(db, shop)
    run(outcome=outcome)
    assert run(RUN + timedelta(days=2)) == (1, 0)
    assert run(RUN + timedelta(days=4)) == (0, 1)


def test_an_email_still_waiting_to_leave_counts_nothing(db, shop, run):
    past_order(db, shop)
    run(outcome="pending")
    assert run(RUN + timedelta(days=3)) == (0, 0)


def test_no_verified_owner_no_count(db, shop, run):
    shop.owner.email_verified = False
    past_order(db, shop)
    run()
    assert run(RUN + timedelta(days=5)) == (0, 0)
    assert counted(db) == set()


def test_a_second_order_gets_its_own_two_days(db, shop, run):
    first = past_order(db, shop)
    run()
    second = past_order(db, shop, ended=RUN + timedelta(hours=5))
    assert run(RUN + timedelta(days=1)) == (1, 0)
    assert run(RUN + timedelta(days=2)) == (0, 1)
    assert counted(db) == {first.id}
    assert run(RUN + timedelta(days=3)) == (0, 1)
    assert counted(db) == {first.id, second.id}


@pytest.mark.parametrize(
    "over",
    [
        {"source": "owner"},
        {"status": "handed"},
        {"status": "cancelled"},
        {"status": "pending"},
        {"ended": RUN + timedelta(hours=1)},
        {"ended": datetime(2027, 2, 28, 12, tzinfo=UTC)},  # before it paid
    ],
)
def test_orders_that_are_none_of_this(db, shop, run, over):
    past_order(db, shop, **over)
    assert run() == (0, 0)
    assert db.query(EmailOutbox).count() == 0


@pytest.mark.parametrize("state", ["notice", "page_only"])
def test_a_business_that_is_not_charged_gets_no_email(db, run, state):
    past_order(db, charged_shop(db, state))
    assert run() == (0, 0)


def test_nothing_happens_while_the_switch_is_off(db, shop, run, monkeypatch):
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", False)
    past_order(db, shop)
    assert run() == (0, 0)
    assert db.query(EmailOutbox).count() == 0


def test_the_switch_ships_off():
    assert SHIPPED is False


def _counted_order(db, shop, run, **over):
    order = past_order(db, shop, **over)
    run()
    run(RUN + timedelta(days=2))
    assert counted(db) == {order.id}
    return order


def test_a_no_show_marked_late_takes_the_count_back(db, shop, run):
    order = _counted_order(db, shop, run)
    order.slot_start, order.slot_end = (
        datetime(2026, 1, 1, 10, tzinfo=UTC),
        datetime(2026, 1, 1, 11, tzinfo=UTC),
    )
    db.commit()
    actions.business_no_show(db, order.id, BUSINESS)
    db.commit()
    assert counted(db) == set()


def test_a_late_cancel_takes_the_count_back(db, shop, run):
    order = _counted_order(db, shop, run)
    actions.business_simple_move(db, order.id, BUSINESS, "cancelled", None)
    db.commit()
    assert counted(db) == set()


def test_marking_ready_or_handed_keeps_one_row(db, shop, run):
    order = _counted_order(db, shop, run)
    actions.business_simple_move(db, order.id, BUSINESS, "ready", None)
    actions.business_hand_over(db, order.id, BUSINESS, None)
    db.commit()
    assert counted(db) == {order.id}
    assert db.query(BillableEvent).count() == 1


def test_a_no_show_undone_and_handed_counts_again(db, shop, run):
    order = _counted_order(db, shop, run, final_total_agorot=8000)
    row = db.query(BillableEvent).one()
    row.status, row.voided_at = "voided", RUN
    db.commit()
    actions.business_hand_over(db, order.id, BUSINESS, None)
    db.commit()
    assert counted(db) == {order.id}
    assert db.query(BillableEvent).one().voided_at is None


def test_the_summary_names_the_order_by_its_own_day(db, shop, run):
    """Counted days later, so the day it was counted says nothing."""
    past_order(db, shop)
    run(RUN)
    run(RUN + timedelta(days=2))
    event = db.query(BillableEvent).one()
    assert billing_report._item_names(db, [event]) == {
        event.id: "הזמנת מוצרים ל-11/04/2027"
    }


def test_an_order_removed_on_a_report_stays_removed(db, shop, run):
    order = _counted_order(db, shop, run)
    row = db.query(BillableEvent).one()
    statement = BillingStatement(
        producer_id=shop.producer.id,
        month=date(2027, 4, 1),
        price_list_version=2,
        bookings=1,
        value_agorot=5600,
        threshold_agorot=0,
        commission_agorot=280,
        subscription_fee_agorot=0,
        adjustment_agorot=0,
        total_agorot=280,
        status="sent",
        sent_at=RUN,
        dispute_until=date(2027, 5, 15),
    )
    db.add(statement)
    db.flush()
    db.add(
        BillingAdjustment(
            producer_id=shop.producer.id,
            statement_id=statement.id,
            kind="dispute",
            status="accepted",
            billable_event_id=row.id,
            reason="לא בא",
            answered_at=RUN,
        )
    )
    row.status, row.voided_at = "voided", RUN
    db.commit()
    assert run(RUN + timedelta(days=3)) == (0, 0)
    actions.business_hand_over(db, order.id, BUSINESS, None)
    db.commit()
    assert counted(db) == set()


def test_an_order_opened_again_is_asked_about_again(db, shop, run):
    order = past_order(db, shop)
    run()
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status="no_show",
            to_status="confirmed",
            actor="business",
            created_at=RUN + timedelta(days=1),
        )
    )
    db.commit()
    assert run(RUN + timedelta(days=2)) == (1, 0)
    assert run(RUN + timedelta(days=4)) == (0, 1)


def test_the_monthly_job_follows_up_before_it_writes(db, monkeypatch):
    from app import database
    from app.services import billing_month

    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr(billing_month, "israel_today", lambda: date(2027, 4, 12))
    monkeypatch.setattr(database, "SessionLocal", lambda: db)
    order = []
    monkeypatch.setattr(
        unmarked,
        "follow_up_unmarked_orders",
        lambda _db: order.append("unmarked") or (0, 0),
    )
    monkeypatch.setattr(
        billing_month, "write_statements", lambda _db: order.append("write") or 0
    )
    billing_month.run_billing_month_job.__wrapped__()
    assert order == ["unmarked", "write"]
