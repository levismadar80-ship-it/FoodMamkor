"""MEH-3180: a confirmed order the business never marked.

Sapir, 24.12.2026: the business is reminded, and two days later the order is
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
    BillingTrack,
)
from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.services import billing_ledger, billing_report, product_order_privacy
from app.services import billing_unmarked_orders as unmarked
from app.services import product_order_actions as actions
from app.services.product_order_state import Actor
from app.services.product_order_clock import as_utc
from app.utils.clock import ISRAEL_TZ
from _test_meh3263_order_route__common import Shop, stored_order

# Monday. An order of Sunday afternoon, and the daily run at 09:20 Israel.
RUN = datetime(2027, 4, 12, 6, 20, tzinfo=UTC)
ENDED = datetime(2027, 4, 11, 13, tzinfo=UTC)
BUSINESS = Actor("business")
SHIPPED = pricing.UNMARKED_ORDERS_COUNT  # before the fixture turns it on


@pytest.fixture(autouse=True)
def switched_on(monkeypatch):
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", True)
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2020, 1, 1))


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
    if state != "page_only":  # it never approved a track
        db.add(
            BillingTrack(
                producer_id=shop.producer.id,
                track="commission",
                starts_on=date(2027, 3, 1),
                price_list_version=2,
                chosen_by="owner",
                chosen_at=datetime(2027, 1, 5, tzinfo=UTC),
            )
        )
    db.commit()
    return shop


@pytest.fixture
def shop(db):
    return charged_shop(db)


def past_order(db, shop, ended=ENDED, status="confirmed", **over):
    over.setdefault("created_at", ended - timedelta(days=1))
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


@pytest.mark.parametrize("free", ["sent before the approval", "stopped now"])
def test_an_order_with_no_commission_is_not_asked_about(db, shop, run, free):
    """The email says the order will be in the month's commission."""
    past_order(db, shop)
    track = db.query(BillingTrack).one()
    if free == "stopped now":
        track.ends_before = RUN.date()
    else:
        track.starts_on = ENDED.date()
    db.commit()
    assert run() == (0, 0)
    assert db.query(EmailOutbox).count() == 0


def test_the_email_says_which_orders_and_until_when(db, shop, run):
    past_order(db, shop)
    past_order(db, shop, ended=ENDED + timedelta(hours=1))
    past_order(db, shop, ended=ENDED - timedelta(days=1))
    run()
    (mail,) = db.query(EmailOutbox).all()
    assert mail.to_email == shop.owner.email
    assert mail.subject == "מהמקור: 3 הזמנות מחכות לעדכון"
    assert "- 10.04.2027: הזמנה אחת\n- 11.04.2027: שתי הזמנות\n" in mail.body
    assert "הזמנה שלא תעודכן עד 14.04.2027 בשעה 09:20 תיספר" in mail.body
    assert "14 ימים אחרי שהוא נשלח אליכם" in mail.body
    assert "דנה" not in mail.body  # no customer is named


def test_one_order_reads_in_the_singular(db, shop, run):
    past_order(db, shop)
    run()
    (mail,) = db.query(EmailOutbox).all()
    assert mail.subject == "מהמקור: הזמנה אחת מחכה לעדכון"
    assert "עוד לא עדכנתם מה קרה עם ההזמנה שנקבעה ל-11.04.2027." in mail.body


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


@pytest.mark.parametrize("outcome", ["skipped", "failed"])
def test_a_later_email_does_not_pass_for_one_that_never_left(db, shop, run, outcome):
    """The second email names only the second order, so it proves nothing about
    the first one: no email is written until the first one's end is known."""
    first = past_order(db, shop)
    run(outcome="pending")
    second = past_order(db, shop, ended=RUN + timedelta(hours=5))
    assert run(RUN + timedelta(days=1)) == (0, 0)
    db.query(EmailOutbox).one().outcome = outcome
    db.commit()
    assert run(RUN + timedelta(days=2)) == (1, 0)
    mail = db.query(EmailOutbox).filter_by(outcome="sent").one()
    assert "שתי הזמנות" in mail.body
    assert run(RUN + timedelta(days=3)) == (0, 0)
    assert run(RUN + timedelta(days=4)) == (0, 2)
    assert counted(db) == {first.id, second.id}


def test_the_two_days_start_when_the_email_left(db, shop, run):
    past_order(db, shop)
    run()
    db.query(EmailOutbox).one().sent_at = RUN + timedelta(minutes=5)
    db.commit()
    assert run(RUN + timedelta(days=2)) == (0, 0)
    assert run(RUN + timedelta(days=3)) == (0, 1)


def test_the_reminder_carries_the_moment_the_orders_were_read(db, shop, monkeypatch):
    monkeypatch.setattr(unmarked, "utc_now", lambda: RUN)
    past_order(db, shop)
    assert unmarked.follow_up_unmarked_orders(db) == (1, 0)
    db.expire_all()
    assert db.query(EmailOutbox).one().created_at == RUN


def test_one_business_failing_does_not_stop_the_next(db, shop, run, monkeypatch):
    other = charged_shop(db)
    past_order(db, shop)
    past_order(db, other)
    real = unmarked._follow_up

    def broken(session, producer, now):
        if producer.id == shop.producer.id:
            raise RuntimeError("one business")
        return real(session, producer, now)

    monkeypatch.setattr(unmarked, "_follow_up", broken)
    assert run() == (1, 0)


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
    _marked_no_show(db, order)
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


def test_counted_again_it_stays_on_its_free_day(db, shop, run, monkeypatch):
    """An order sent before the approval has no commission, also when a no-show
    is taken back and it is handed after all."""
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    order = past_order(db, shop, created_at=datetime(2027, 2, 27, 9, tzinfo=UTC))
    for _ in range(2):
        billing_ledger.record_product_order_handed(db, order)
        db.commit()
        row = db.query(BillableEvent).one()
        assert (row.status, row.occurred_at) == ("counted", order.created_at)
        row.status, row.voided_at = "voided", RUN
        db.commit()


def test_the_summary_names_the_order_by_its_own_day(db, shop, run):
    """Counted days later, so the day it was counted says nothing."""
    past_order(db, shop)
    run(RUN)
    run(RUN + timedelta(days=2))
    event = db.query(BillableEvent).one()
    assert billing_report._item_names(db, [event]) == {
        event.id: "הזמנת מוצרים ל-11.04.2027"
    }


def _statement(db, shop, row, status):
    """The summary of the month the order was counted in."""
    owed = 0 if status == "nothing_due" else 280  # 0: under the threshold
    statement = BillingStatement(
        producer_id=shop.producer.id,
        month=as_utc(row.occurred_at).astimezone(ISRAEL_TZ).date().replace(day=1),
        price_list_version=2,
        bookings=1,
        value_agorot=5600,
        threshold_agorot=0 if owed else 100_000,
        commission_agorot=owed,
        subscription_fee_agorot=0,
        adjustment_agorot=0,
        total_agorot=owed,
        status=status,
        sent_at=RUN,
        dispute_until=date(2027, 5, 15),
    )
    db.add(statement)
    db.commit()
    return statement


def _marked_no_show(db, order):
    """The real clock is before the test's days, so the slot moves back."""
    order.slot_start, order.slot_end = (
        datetime(2026, 1, 1, 10, tzinfo=UTC),
        datetime(2026, 1, 1, 11, tzinfo=UTC),
    )
    db.commit()
    actions.business_no_show(db, order.id, BUSINESS)
    db.commit()


@pytest.mark.parametrize(
    ("status", "stays"),
    [
        ("draft", False),
        ("sent", False),
        ("due", True),
        ("paid", True),
        ("nothing_due", True),
    ],
)
def test_a_mark_after_the_month_closed_does_not_open_a_second_charge(
    db, shop, run, status, stays
):
    order = _counted_order(db, shop, run)
    row = db.query(BillableEvent).one()
    when = row.occurred_at
    _statement(db, shop, row, status)
    _marked_no_show(db, order)
    assert counted(db) == ({order.id} if stays else set())
    actions.business_undo_no_show(db, order.id, BUSINESS)
    db.commit()
    actions.business_hand_over(db, order.id, BUSINESS, None)
    db.commit()
    assert counted(db) == {order.id}
    again = db.query(BillableEvent).one()
    assert (again.occurred_at == when) is stays  # charged in its own month only


def test_a_buyer_who_deletes_the_account_takes_the_count_back(
    db, shop, run, monkeypatch
):
    order = _counted_order(db, shop, run)
    monkeypatch.setattr(
        product_order_privacy,
        "own_orders_clause",
        lambda _user: ProductOrder.id == order.id,
    )
    product_order_privacy.release_buyer_orders(db, shop.owner.id)
    db.commit()
    assert counted(db) == set()


def test_a_report_that_was_turned_down_holds_nothing_back(db, shop, run):
    order = _counted_order(db, shop, run)
    row = db.query(BillableEvent).one()
    _report(db, _statement(db, shop, row, "sent"), row, "rejected")
    _marked_no_show(db, order)
    actions.business_undo_no_show(db, order.id, BUSINESS)
    db.commit()
    actions.business_hand_over(db, order.id, BUSINESS, None)
    db.commit()
    assert counted(db) == {order.id}


def _report(db, statement, row, status):
    db.add(
        BillingAdjustment(
            producer_id=statement.producer_id,
            statement_id=statement.id,
            kind="dispute",
            status=status,
            billable_event_id=row.id,
            reason="לא בא",
            answered_at=RUN,
        )
    )
    db.commit()


def test_an_order_removed_on_a_report_stays_removed(db, shop, run):
    order = _counted_order(db, shop, run)
    row = db.query(BillableEvent).one()
    _report(db, _statement(db, shop, row, "sent"), row, "accepted")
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
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2020, 1, 1))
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


def test_a_failing_follow_up_does_not_hold_the_summaries(db, monkeypatch):
    from app import database
    from app.services import billing_month

    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2020, 1, 1))
    monkeypatch.setattr(billing_month, "israel_today", lambda: date(2027, 4, 12))
    monkeypatch.setattr(database, "SessionLocal", lambda: db)

    def broken(_db):
        raise RuntimeError("the follow-up")

    written = []
    monkeypatch.setattr(unmarked, "follow_up_unmarked_orders", broken)
    monkeypatch.setattr(
        billing_month, "write_statements", lambda _db: written.append(1) or 0
    )
    billing_month.run_billing_month_job.__wrapped__()
    assert written == [1]
