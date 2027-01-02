"""MEH-3180: a business that does not pay, computed from its bill (off).

Fourteen days to pay from the day the bill was sent, a reminder, and fourteen
days more. Then new paid orders stop, and a payment opens them. Nobody is
marked by hand, so nobody can stay closed after paying.
"""

import json
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from app import pricing
from app.models.billing import BusinessBilling
from app.models.billing_accounts import BillingStatement
from app.models.billing_payments import BillingPaymentRequest
from app.models.models import Producer
from app.services import (
    billing_account,
    billing_debt,
    billing_ledger,
    billing_objection,
    billing_payments,
    capabilities,
)
from app.services.billing_objection import ObjectionRefused
from conftest import auth_header, make_producer
from fastapi import HTTPException
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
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

HE = Path(__file__).resolve().parents[1] / "frontend" / "messages" / "he.json"
DUE_ON = date(2027, 4, 30)  # 14 days after the bill was sent, on 16/4
REMINDED = date(2027, 5, 2)
LAST_DAY = date(2027, 5, 16)  # 14 days after the reminder
STOPPED = date(2027, 5, 17)


@pytest.fixture
def today(monkeypatch, open_bills):  # noqa: F811
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    monkeypatch.setattr(pricing, "DEBT_STOPS_ORDERS", True)

    def set_to(day):
        open_bills(day)
        at = datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc)
        for module in (billing_debt, billing_objection, capabilities):
            monkeypatch.setattr(module, "israel_today", lambda: day)
        monkeypatch.setattr(billing_objection, "utc_now", lambda: at)

    set_to(CLOSED_ON)
    return set_to


def stopped(db, owner):  # noqa: F811
    db.commit()
    return capabilities.orders_stopped(db, owner.producer_id)


def send_bill(db, owner):  # noqa: F811
    bill = billing_payments.open_request(db, owner.producer_id)
    billing_payments.mark_sent(db, bill)
    db.commit()
    return bill


def remind(db, today, day=REMINDED):
    today(day)
    due = billing_debt.reminders_due(db)
    for bill in due:
        billing_debt.mark_reminded(bill)
    db.commit()
    return len(due)


@pytest.fixture
def owing(db, owner, today):  # noqa: F811
    """50 ₪, billed on 16/4 and reminded on 2/5."""
    close_march(db, owner, today)
    send_bill(db, owner)
    assert remind(db, today) == 1
    return owner


# ---------- the days ----------


def test_a_reminder_is_due_only_after_the_last_day_to_pay(db, owner, today):  # noqa: F811
    close_march(db, owner, today)
    today(date(2027, 6, 30))
    assert billing_debt.reminders_due(db) == []  # never sent, so no day ran
    today(CLOSED_ON)
    send_bill(db, owner)
    today(DUE_ON)
    assert billing_debt.reminders_due(db) == []
    assert remind(db, today, date(2027, 5, 1)) == 1
    assert remind(db, today, date(2027, 5, 2)) == 0  # one reminder


def test_orders_stop_fourteen_days_after_the_reminder_and_not_before(db, owing, today):
    for day in (REMINDED, LAST_DAY):
        today(day)
        assert stopped(db, owing) is False
    today(STOPPED)
    assert stopped(db, owing) is True


def test_with_no_reminder_nothing_ever_stops(db, owner, today):  # noqa: F811
    close_march(db, owner, today)
    send_bill(db, owner)
    today(date(2027, 12, 1))
    assert stopped(db, owner) is False


def test_while_the_switch_is_off_a_debt_stops_nothing(db, owing, today, monkeypatch):
    today(STOPPED)
    assert stopped(db, owing) is True
    monkeypatch.setattr(pricing, "DEBT_STOPS_ORDERS", False)
    assert stopped(db, owing) is False


def test_it_stays_off_while_the_terms_promise_the_opposite():
    """§4 «unpaid» tells a business that owes that it keeps getting order
    requests. The switch may move only with that sentence, and a rewording of
    it fails here too, so that someone updates the words below."""
    terms = json.loads(HE.read_text(encoding="utf-8"))
    unpaid = terms["terms_business"]["sections"]["pricing"]["unpaid"]
    promised = "ימשיך לקבל בקשות הזמנה מהעמוד" in unpaid
    assert promised is not pricing.DEBT_STOPS_ORDERS


# ---------- what a payment opens ----------


def test_paying_opens_the_orders_at_once(db, owing, today):
    today(STOPPED)
    pay(db, owing, 5000)
    assert stopped(db, owing) is False


def test_a_part_that_leaves_less_than_the_smallest_charge_opens_too(db, owing, today):
    today(STOPPED)
    pay(db, owing, 3000, "1")
    assert stopped(db, owing) is True  # 20 ₪ still owed
    pay(db, owing, 1, "2")
    assert stopped(db, owing) is False


@pytest.mark.parametrize("paid", ["before the last day", "after the reminder"])
def test_a_part_payment_does_not_bring_a_second_reminder(db, owner, today, paid):  # noqa: F811
    """It replaces the bill by one of what is left: two rows, one debt."""
    close_march(db, owner, today)
    send_bill(db, owner)
    if paid == "after the reminder":
        assert remind(db, today) == 1
    pay(db, owner, 1000)
    left = send_bill(db, owner)
    assert (left.amount_agorot, left.due_on) == (4000, DUE_ON)
    told = [remind(db, today, day) for day in (REMINDED, date(2027, 5, 3))]
    assert told == ([1, 0] if paid == "before the last day" else [0, 0])


def test_a_reminder_that_came_back_is_sent_again_after_a_part_payment(db, owing, today):
    pay(db, owing, 1000)
    send_bill(db, owing)
    assert remind(db, today, date(2027, 5, 3)) == 0
    # What services/billing_mail.py does when the reminder came back.
    db.query(BillingPaymentRequest).update({"reminded_on": None})
    assert remind(db, today, date(2027, 5, 4)) == 1


def take_back(db, owner, payment):  # noqa: F811
    billing_payments.reverse_payment(db, payment.id)
    db.commit()


def test_a_payment_taken_back_months_later_starts_the_days_again(db, owing, today):
    """What was paid was not a debt, so its old reminder stops nothing: the
    business is told again, and gets all its days and a reminder of its own."""
    paid, _ = pay(db, owing, 5000)
    back = date(2027, 9, 1)
    today(back)
    take_back(db, owing, paid)
    assert owes(db, owing) == 5000
    assert stopped(db, owing) is False
    assert billing_debt.reminders_due(db) == []
    assert send_bill(db, owing).due_on == date(2027, 9, 15)
    assert remind(db, today, date(2027, 9, 15)) == 0
    assert remind(db, today, date(2027, 9, 16)) == 1
    today(date(2027, 9, 30))
    assert stopped(db, owing) is False
    today(date(2027, 10, 1))
    assert stopped(db, owing) is True


def test_taking_a_payment_back_twice_gives_no_more_days(db, owing, today):
    paid, _ = pay(db, owing, 5000)
    take_back(db, owing, paid)
    sent = send_bill(db, owing).due_on
    take_back(db, owing, paid)
    db.expire_all()
    assert billing_payments.open_request(db, owing.producer_id).due_on == sent


def test_a_part_taken_back_leaves_the_debt_its_reminder(db, owing, today):
    """The debt was never covered, so nothing starts again."""
    part, _ = pay(db, owing, 1000)
    take_back(db, owing, part)
    send_bill(db, owing)
    today(STOPPED)
    assert stopped(db, owing) is True


def test_a_reminder_never_leaves_with_the_bill_of_the_same_debt(db, owner, today):  # noqa: F811
    """Part paid after the last day to pay, before the reminder left."""
    close_march(db, owner, today)
    send_bill(db, owner)
    today(REMINDED)
    pay(db, owner, 1000)
    send_bill(db, owner)
    assert billing_debt.reminders_due(db) == []
    assert remind(db, today, date(2027, 5, 3)) == 1


def test_a_reminder_never_leaves_with_the_bill_of_a_later_month(db, owner, today):  # noqa: F811
    """The old bill's reminder was held (an objection, an email that came back),
    and the next month closes the morning it may leave: one sum that day."""
    close_march(db, owner, today)
    send_bill(db, owner)
    book(db, owner, 1500, date(2027, 4, 25))
    today(date(2027, 5, 3))
    run()
    today(date(2027, 5, 18))
    run()
    assert send_bill(db, owner).amount_agorot == 10000
    assert billing_debt.reminders_due(db) == []
    assert remind(db, today, date(2027, 5, 19)) == 1


def test_a_new_month_does_not_give_the_old_debt_more_days(db, owing, today):
    """The next bill replaces the open one; the old debt keeps its reminder."""
    book(db, owing, 1500, date(2027, 4, 25))
    today(date(2027, 5, 3))
    run()
    today(date(2027, 5, 18))
    run()
    assert owes(db, owing) == 10000
    assert stopped(db, owing) is True
    # Paying the old month alone opens the orders: the new one has its days.
    pay(db, owing, 5000)
    assert stopped(db, owing) is False


def test_a_payment_does_not_open_what_the_missing_approval_closed(db, owing, today):
    db.get(BusinessBilling, owing.producer_id).state = "page_only"
    today(STOPPED)
    pay(db, owing, 5000)
    assert stopped(db, owing) is True
    with pytest.raises(HTTPException) as caught:
        capabilities.require_paid_tool(db, owing.producer_id, "group_buy")
    assert caught.value.detail == capabilities.APPROVE_FIRST_DETAIL


def test_a_debt_does_not_ask_the_business_to_approve_terms_it_approved(
    db, owing, today
):
    today(STOPPED)
    with pytest.raises(HTTPException) as caught:
        capabilities.require_paid_tool(db, owing.producer_id, "group_buy")
    assert caught.value.detail == capabilities.PAID_TOOL_CLOSED_DETAIL
    pay(db, owing, 5000)
    capabilities.require_paid_tool(db, owing.producer_id, "group_buy")


def test_only_the_business_that_owes_stops(db, owing, today):
    other = make_producer(db, name="גבינות הנחל")
    db.add(BusinessBilling(producer_id=other.id, state="active"))
    db.commit()
    today(STOPPED)
    both = [owing.producer_id, other.id]
    assert capabilities.stopped_among(db, both) == {owing.producer_id}


def test_a_stopped_business_still_signs_in_sees_its_page_and_its_months(
    client, db, owing, today
):
    today(STOPPED)
    assert stopped(db, owing) is True
    me = client.get("/producers/me", headers=auth_header(owing))
    assert me.status_code == 200
    months = client.get("/producers/me/billing/statements", headers=auth_header(owing))
    assert months.status_code == 200 and len(months.json()) == 1
    page = client.get(f"/producers/{owing.producer_id}")
    assert page.status_code == 200
    assert db.get(Producer, owing.producer_id).status == "approved"


# ---------- an objection ----------


def objects(db, owner, reason="ההזמנה הזאת לא שלי"):  # noqa: F811
    row = billing_objection.object_to_bill(db, statement(db, owner), reason)
    db.commit()
    return row


def refusal(call):
    with pytest.raises(ObjectionRefused) as caught:
        call()
    return caught.value.code


def test_an_open_objection_holds_the_stop_and_the_reminder(db, owner, today):  # noqa: F811
    close_march(db, owner, today)
    send_bill(db, owner)
    row = objects(db, owner)
    today(date(2027, 6, 1))
    assert billing_debt.reminders_due(db) == []
    billing_objection.answer_objection(db, row, answer="בדקנו, הסכום נכון")
    assert len(billing_debt.reminders_due(db)) == 1


def test_a_rejected_objection_gives_fourteen_days_from_the_answer(db, owing, today):
    row = objects(db, owing)
    today(date(2027, 6, 1))
    assert stopped(db, owing) is False
    billing_objection.answer_objection(db, row, answer="בדקנו, הסכום נכון")
    today(date(2027, 6, 15))
    assert stopped(db, owing) is False
    today(date(2027, 6, 16))
    assert stopped(db, owing) is True


@pytest.mark.parametrize(("lower_by", "left"), [(1000, 4000), (5000, 0)])
def test_an_accepted_objection_lowers_the_bill(db, owing, today, lower_by, left):
    row = objects(db, owing)
    billing_objection.answer_objection(
        db, row, answer="צודקים", lower_by=lower_by, about_no_booking=True
    )
    db.commit()
    assert owes(db, owing) == left
    month = statement(db, owing)
    assert (month.total_agorot, month.status) == (
        left,
        "due" if left else "nothing_due",
    )
    bill = billing_payments.open_request(db, owing.producer_id)
    assert (bill.amount_agorot if bill else 0) == left


def test_one_objection_a_month_and_only_while_the_days_run(db, owing, today):
    row = objects(db, owing)
    assert refusal(lambda: objects(db, owing)) == "billing_objection_once"
    too_much = refusal(
        lambda: billing_objection.answer_objection(
            db, row, answer="א", lower_by=5001, about_no_booking=True
        )
    )
    assert too_much == "billing_objection_answer"
    billing_objection.answer_objection(db, row, answer="בדקנו")
    again = refusal(lambda: billing_objection.answer_objection(db, row, answer="שוב"))
    assert again == "billing_objection_answer"
    assert refusal(lambda: objects(db, owing)) == "billing_objection_once"


def test_an_objection_is_refused_after_the_last_day_and_before_a_bill(
    db,
    owner,
    today,  # noqa: F811
):
    book(db, owner, 1500)
    today(date(2027, 4, 1))
    run()
    assert refusal(lambda: objects(db, owner)) == "billing_objection_no_bill"
    db.rollback()  # as a refused request does
    today(CLOSED_ON)
    run()
    send_bill(db, owner)
    remind(db, today)
    today(STOPPED)
    assert refusal(lambda: objects(db, owner)) == "billing_objection_late"


def april_too(db, owner, today):  # noqa: F811
    """A second month, 50 ₪, on the bill that replaces the first one."""
    booking = book(db, owner, 1500, date(2027, 4, 25))
    today(date(2027, 5, 3))
    run()
    today(date(2027, 5, 18))
    run()
    april = db.query(BillingStatement).filter_by(month=date(2027, 4, 1)).one_or_none()
    return april, booking


def test_an_objection_reaches_an_older_month_of_the_bill(db, owing, today):
    """The open bill names April; March is on it too, and was reminded."""
    april_too(db, owing, today)
    march = db.query(BillingStatement).filter_by(month=date(2027, 3, 1)).one()
    today(date(2027, 5, 16))
    assert billing_objection.object_to_bill(db, march, "לא שלנו")
    today(date(2027, 5, 18))
    assert stopped(db, owing) is False


def test_an_objection_to_one_month_leaves_the_debt_of_the_other(db, owing, today):
    april, _ = april_too(db, owing, today)
    billing_objection.object_to_bill(db, april, "לא שלנו")
    db.commit()
    assert stopped(db, owing) is True  # March is still owed


def test_an_objection_to_a_booking_that_is_cancelled_later_is_credited_once(
    db,
    owner,
    today,  # noqa: F811
):
    booking = close_march(db, owner, today)
    send_bill(db, owner)
    row = billing_objection.object_to_bill(
        db, statement(db, owner), "לא התקיימה", booking=booking
    )
    billing_objection.answer_objection(db, row, answer="צודקים", booking=booking)
    db.commit()
    assert owes(db, owner) == 0
    run()
    assert owes(db, owner) == 0


def test_an_objection_that_did_not_name_its_booking_is_credited_once(
    db,
    owner,
    today,  # noqa: F811
):
    """The business wrote about a booking in words only, and the answer names it."""
    booking = close_march(db, owner, today)
    send_bill(db, owner)
    row = objects(db, owner)
    say = refusal(
        lambda: billing_objection.answer_objection(db, row, answer="א", lower_by=5000)
    )
    assert say == "billing_objection_say_which_booking"
    billing_objection.answer_objection(db, row, answer="צודקים", booking=booking)
    db.commit()
    assert row.billable_event_id == booking.id
    run()
    assert owes(db, owner) == 0


def test_an_objection_about_a_booking_is_not_answered_with_a_bare_sum(
    db,
    owner,
    today,  # noqa: F811
):
    """The row would keep the booking's id beside a sum that is not its fee, and
    another booking cancelled later would be credited too little."""
    booking = close_march(db, owner, today)
    send_bill(db, owner)
    statement = db.query(BillingStatement).one()
    row = billing_objection.object_to_bill(db, statement, "לא", booking=booking)
    say = refusal(
        lambda: billing_objection.answer_objection(
            db, row, answer="א", lower_by=1000, about_no_booking=True
        )
    )
    assert say == "billing_objection_say_which_booking"


def test_an_objection_names_a_booking_of_its_own_month(db, owing, today):
    _, of_april = april_too(db, owing, today)
    march = db.query(BillingStatement).filter_by(month=date(2027, 3, 1)).one()
    today(date(2027, 5, 16))
    other = "billing_objection_booking"
    call = billing_objection.object_to_bill
    assert refusal(lambda: call(db, march, "לא", booking=of_april)) == other
    row = call(db, march, "לא")
    answer = billing_objection.answer_objection
    assert refusal(lambda: answer(db, row, answer="א", booking=of_april)) == other


def test_a_booking_taken_off_by_an_objection_is_never_counted_again(
    db,
    owner,
    today,  # noqa: F811
):
    booking = close_march(db, owner, today)
    send_bill(db, owner)
    row = objects(db, owner)
    billing_objection.answer_objection(db, row, answer="צודקים", booking=booking)
    db.commit()
    assert billing_ledger.is_settled(db, booking.kind, booking.source_id) is True


@pytest.mark.parametrize("answered", [False, True])
def test_an_objection_to_a_month_that_was_paid_holds_no_other_debt(
    db, owing, today, answered
):
    """March was paid. April is owed and was reminded: an objection to March,
    open or just answered, does not give April more days."""
    row = objects(db, owing)
    pay(db, owing, 5000)
    april_too(db, owing, today)
    send_bill(db, owing)
    assert remind(db, today, date(2027, 6, 3)) == 1
    if answered:
        today(date(2027, 6, 17))
        billing_objection.answer_objection(db, row, answer="בדקנו")
    today(date(2027, 6, 18))
    assert stopped(db, owing) is True


def test_a_deleted_page_is_not_due_a_reminder(db, owner, today):  # noqa: F811
    close_march(db, owner, today)
    send_bill(db, owner)
    ref, owner.producer_id = owner.producer_id, None
    db.flush()
    db.delete(db.get(Producer, ref))
    db.commit()
    today(date(2027, 6, 1))
    assert billing_debt.reminders_due(db) == []


def test_an_objection_is_answered_after_the_page_was_deleted(db, owner, today):  # noqa: F811
    close_march(db, owner, today)
    send_bill(db, owner)
    row = objects(db, owner)
    ref = owner.producer_id
    owner.producer_id = None
    db.flush()
    db.delete(db.get(Producer, ref))
    db.commit()
    billing_objection.answer_objection(
        db, row, answer="צודקים", lower_by=1000, about_no_booking=True
    )
    db.commit()
    assert billing_account.balance(db, ref) == 4000
