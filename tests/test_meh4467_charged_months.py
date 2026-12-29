"""MEH-4467: the monthly summary, what came back, and the account of who leaves.

Each test here fails on a planted fault (mutmut) that every other billing test
let through. The rules: a job deals with every business and says how many, one
business's month is never changed by another's rows, the email says exactly
what was counted, and a business that leaves is told once and forgiven once.
"""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingLastLetter,
    BillingStatement,
    BillingTrack,
)
from app.models.billing_payments import BillingPaymentRequest
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.services import (
    billing_account,
    billing_closing,
    billing_mail,
    billing_month,
    billing_payments,
    billing_track,
)
from app.services.billing_summary import Month
from app.utils.clock import utc_now
from test_meh3180_billing_mail import bounced
from test_meh3180_billing_notice import charged_months
from test_meh3180_closing import mid_april, rows_of  # noqa: F401
from test_meh3180_debt_stop import REMINDED, today  # noqa: F401
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    BILLED_FROM,
    SENT_ON,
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
    cancel,
    close_march,
    days,
    open_bills,
    owes,
    pay,
)
from test_meh4467_charged_money import adjust, drafted

APRIL = date(2027, 4, 1)
MARCH = Month(2027, 3)


def neighbour(db, shekels=1500, **more):
    other = billed(db, name="משק שכן", email="neighbour@farm.co.il", **more)
    if shekels:
        book(db, other, shekels)
    return other


def producer_of(db, who):
    return db.get(Producer, who.producer_id)


def adjustments(db, who):
    db.expire_all()
    rows = db.query(BillingAdjustment).filter_by(producer_ref=who.producer_id)
    return [(row.kind, row.amount_agorot) for row in rows]


# ---------- the words of the summary ----------


REPORT = (
    "יש ברשימה הזמנה שלא התקיימה? אפשר לדווח עליה עד 15.04.2027, כולל. לא נחייב "
    "עליה עד שנבדוק, ואם לא התקיימה נוריד אותה מהסכום לתשלום.\n\n"
)


@pytest.mark.parametrize(
    ("bookings", "commission", "fee", "counted"),
    [
        (0, 0, 4900, "לא נספרו הזמנות בתשלום דרך מהמקור.\nדמי מנוי: 49 ₪\n"),
        (
            1,
            5000,
            0,
            "נספרה הזמנה אחת בסכום של 1,500 ₪ דרך מהמקור.\nעמלה: 50 ₪\n",
        ),
        (
            3,
            5000,
            4900,
            "נספרו 3 הזמנות בסכום של 1,500 ₪ דרך מהמקור.\nעמלה: 50 ₪\nדמי מנוי: 49 ₪\n",
        ),
    ],
)
@pytest.mark.parametrize("leaving", [None, True])
def test_the_summary_says_exactly_what_was_counted(  # noqa: PLR0913
    monkeypatch, bookings, commission, fee, counted, leaving
):
    monkeypatch.setattr(
        billing_month, "settings", SimpleNamespace(frontend_url="https://site")
    )
    row = SimpleNamespace(
        month=BILLED_FROM,
        bookings=bookings,
        value_agorot=150_000 if bookings else 0,
        commission_agorot=commission,
        subscription_fee_agorot=fee,
        total_agorot=commission + fee,
    )
    more = {} if leaving is None else {"leaving": leaving}
    subject, body = billing_month.build_summary_email(
        "משק הדגן", row, date(2027, 4, 15), **more
    )
    total = f"{(commission + fee) // 100} ₪"
    link = (
        "" if leaving else "לפירוט המלא: https://site/he/producer/dashboard/billing\n\n"
    )
    assert subject == f"מהמקור: הסיכום של מרץ 2027, {total}"
    assert body == (
        "שלום משק הדגן,\n\n"
        "זה הסיכום של מרץ 2027. עוד לא חויבתם, ואין צורך לעשות דבר עכשיו.\n\n"
        f"{counted}סך הכול לתשלום: {total}\n\n"
        f"{REPORT if commission else ''}"
        "הסיכום הזה הוא לא קבלה. קבלה תישלח אחרי התשלום.\n\n"
        f"{link}צוות מהמקור"
    )


def test_the_last_day_to_report_is_counted_from_the_day_in_israel(monkeypatch):
    """23:30 on 1/4 in London is already 2/4 here."""
    late = datetime(2027, 4, 1, 23, 30, tzinfo=timezone.utc)
    monkeypatch.setattr(billing_month, "utc_now", lambda: late)
    row = SimpleNamespace(price_list_version=2)
    days_to_report = pricing.PRICE_LISTS[2].dispute_days
    assert billing_month._days_to_report(row) == date(2027, 4, 2) + timedelta(
        days=days_to_report
    )


# ---------- writing and sending ----------


def test_every_business_is_summed_up_and_told_and_counted(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    mail,  # noqa: F811
):
    neighbour(db)
    waits = billed(db, name="מאפייה", email="bakery@farm.co.il", state="notice")
    book(db, owner, 1500)
    assert billing_month.write_statements(db) == 2
    assert billing_month.write_statements(db) == 0
    assert rows_of(db, waits.producer_id) == []  # not charged yet
    mail["answer"] = "failed"
    assert billing_month.send_summaries(db) == 0
    mail["answer"] = "sent"
    mail["sent"].clear()
    assert billing_month.send_summaries(db) == 2
    assert sorted(to for to, *_ in mail["sent"]) == [
        "neighbour@farm.co.il",
        "owner@farm.co.il",
    ]
    assert billing_month.send_summaries(db) == 0


def test_a_summary_that_is_not_a_draft_is_not_sent_again(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    mail,  # noqa: F811
):
    """The list is read first; by its turn another run may have sent it."""
    book(db, owner, 1500)
    run()
    neighbour(db)
    billing_month.write_statements(db)  # a draft of somebody else waits
    mail["sent"].clear()
    assert billing_month._send_statement(db, statement(db, owner).id) is False
    assert billing_month._send_statement(db, uuid4()) is False
    assert mail["sent"] == []


def test_a_month_that_was_all_cancelled_is_not_told_and_not_counted(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    mail,  # noqa: F811
):
    event = book(db, owner, 1500)
    billing_month.write_statements(db)
    cancel(db, event, APRIL)
    assert billing_month.send_summaries(db) == 0
    assert mail["sent"] == []
    assert rows_of(db, owner.producer_id) == [(BILLED_FROM, "nothing_due", 0)]


@pytest.mark.parametrize("which", [None, "owner", "business"])
def test_a_summary_of_a_test_row_says_so_to_whoever_sends_it(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    monkeypatch,
    which,
):
    book(db, owner, 1500)
    billing_month.write_statements(db)
    producer = producer_of(db, owner)
    if which:
        (owner if which == "owner" else producer).is_test = True
    db.commit()
    asked = []
    monkeypatch.setattr(
        billing_month,
        "send_email_result",
        lambda *_, **about: (asked.append(about), "sent")[1],
    )
    row = statement(db, owner)
    assert billing_month.send_statement(db, row, producer) is True
    assert asked == [{"kind": "billing_month", "test_cause": which is not None}]
    letter = billing_month.write_letter(db, row, producer)
    assert letter.test is (which is not None)
    assert "/producer/dashboard/billing" in letter.body
    letter = billing_month.letter_to(row, "משק", "a@farm.co.il")
    assert (letter.test, "/producer/dashboard/billing" in letter.body) == (False, True)


def test_with_nobody_to_write_to_there_is_no_letter(db, owner, switched_on):  # noqa: F811
    book(db, owner, 1500)
    billing_month.write_statements(db)
    owner.email_verified = False
    db.commit()
    row, producer = statement(db, owner), producer_of(db, owner)
    assert billing_month.write_letter(db, row, producer) is None
    assert billing_month.send_statement(db, row, producer) is False


# ---------- which rows a month reads ----------


def test_a_month_reads_its_own_first_moment_and_not_the_next_months(db, owner):  # noqa: F811
    first, after = MARCH.start(), MARCH.next().start()
    for at in (first - timedelta(seconds=1), first, after):
        row = book(db, owner, 100)
        row.occurred_at = at
    db.commit()
    found = billing_month.events_of(db, owner.producer_id, MARCH).all()
    assert [row.occurred_at for row in found] == [first]


def test_two_bookings_of_one_moment_are_read_in_one_order(db, owner):  # noqa: F811
    """Which of them passes the free sum must not change from day to day."""
    ids = [book(db, owner, 100).id for _ in range(6)]
    found = billing_month.events_of(db, owner.producer_id, MARCH).all()
    assert [row.id for row in found] == sorted(ids)


def test_a_booking_is_read_with_all_its_facts(db, owner):  # noqa: F811
    row = book(db, owner, 200)
    row.kind, row.quantity = "rescue_bag", 3
    booking = billing_month.booking_of(row)
    assert (booking.kind, booking.quantity) == ("rescue_bag", 3)
    assert (booking.base_amount_agorot, booking.fee_agorot) == (20000, 1000)


def test_a_track_that_ended_is_read_with_its_end_and_in_order(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
):
    approve(db, owner.producer_id, "monthly", APRIL)
    approve(db, owner.producer_id, "page_only", date(2027, 5, 1))
    account = billing_month.account_for(db, producer_of(db, owner), MARCH)
    [plan] = account.subscriptions
    assert (plan.starts_on, plan.ends_before) == (APRIL, date(2027, 5, 1))
    assert account.approved == ((BILLED_FROM, APRIL), (APRIL, date(2027, 5, 1)))


def test_the_tracks_are_read_from_the_first_to_the_last(db, owner):  # noqa: F811
    starts = [date(2027, month, 1) for month in (7, 5, 8, 6)]
    for day in starts:
        db.add(
            BillingTrack(
                producer_id=owner.producer_id,
                track="commission",
                starts_on=day,
                ends_before=day + timedelta(days=20),
                price_list_version=2,
                chosen_by="owner",
            )
        )
    db.commit()
    account = billing_month.account_for(db, producer_of(db, owner), MARCH)
    assert [day for day, _ in account.approved] == [BILLED_FROM, *sorted(starts)]


def test_the_last_reduced_month_is_kept_until_the_notice(
    db,
    owner,  # noqa: F811
    monkeypatch,
):
    """More months were charged than the gift has; no notice ended it yet."""
    monkeypatch.setattr(billing_month, "_joiner_months", lambda _producer: 3)
    charged_months(db, owner, 5)
    used = billing_month._joiner_months_used(db, producer_of(db, owner), Month(2028, 3))
    assert used == 2


@pytest.mark.parametrize(("given", "kept"), [(0, True), (1, False)])
def test_a_reduced_month_is_used_up_from_the_smallest_charge(monkeypatch, given, kept):
    monkeypatch.setattr(billing_account, "given_back", lambda *_: given)
    least = pricing.PRICE_LISTS[2].min_charge_agorot
    row = SimpleNamespace(
        commission_agorot=least + 500,
        adjustment_agorot=-500,
        subscription_fee_agorot=0,
        price_list_version=2,
        uses_joiner_month=True,
    )
    billing_month.refresh_total(None, row)
    assert (row.total_agorot, row.uses_joiner_month) == (least, kept)


# ---------- what was taken off, and what was cancelled later ----------


def test_what_the_admin_took_off_is_of_this_month_and_by_hand(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
):
    other = neighbour(db)
    book(db, owner, 1500)
    billing_month.write_statements(db)
    mine = statement(db, owner)
    assert billing_month._lowered_by_hand(db, mine) == 0
    adjust(db, mine, "manual", -300)
    adjust(db, mine, "manual", -50, status="rejected")
    adjust(db, mine, "refund", -100)
    later = adjust(db, mine, "manual", -70)
    later.reason = billing_month.CANCELLED_AFTER_SUMMARY
    db.commit()
    adjust(db, statement(db, other), "manual", -200)
    assert billing_month._lowered_by_hand(db, mine) == -300


@pytest.mark.parametrize(("owed_now", "change"), [(3000, -500), (3500, 0), (4000, 0)])
def test_only_what_was_not_taken_off_yet_is_credited(  # noqa: PLR0913
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    monkeypatch,
    owed_now,
    change,
):
    """5,000 were told. A report took off 1,000 and an objection to a booking
    500; the 300 the admin took off are about no booking."""
    other = neighbour(db)
    events = [book(db, owner, 500) for _ in range(3)]
    run()
    mine = statement(db, owner)
    adjust(db, mine, "dispute", -1000, billable_event_id=events[0].id)
    adjust(db, mine, "objection", -500, billable_event_id=events[1].id)
    adjust(db, mine, "manual", -300)
    refused = {"status": "rejected", "billable_event_id": events[2].id}
    adjust(db, mine, "dispute", -100, **refused)
    adjust(db, statement(db, other), "refund", -200)
    monkeypatch.setattr(
        billing_month,
        "compute",
        lambda *_: SimpleNamespace(commission_agorot=owed_now),
    )
    found = billing_month._cancelled_since(db, mine, producer_of(db, owner))
    assert found == change


def test_no_more_is_credited_than_is_left_of_the_month(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    monkeypatch,
):
    book(db, owner, 1500)
    run()
    mine = statement(db, owner)
    adjust(db, mine, "manual", -1000)
    mine.adjustment_agorot, mine.total_agorot = -1000, 4000
    adjust(db, mine, "refund", -3800)
    nothing = SimpleNamespace(commission_agorot=0)
    monkeypatch.setattr(billing_month, "compute", lambda *_: nothing)
    found = billing_month._cancelled_since(db, mine, producer_of(db, owner))
    assert found == -200


def test_every_charged_month_with_a_cancelled_booking_is_credited_and_counted(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    other = neighbour(db, 0)
    theirs = book(db, other, 1500)
    mine = close_march(db, owner, open_bills)
    for event in (mine, theirs):
        cancel(db, event, CLOSED_ON)
    assert billing_month.credit_cancelled(db, owner.producer_id) == 1
    assert (owes(db, owner), owes(db, other)) == (0, 5000)
    assert billing_month.credit_cancelled(db) == 1
    assert (owes(db, owner), owes(db, other)) == (0, 0)
    assert billing_month.credit_cancelled(db) == 0
    [row] = db.query(BillingAdjustment).filter_by(producer_ref=owner.producer_id)
    assert (row.producer_id, row.kind, row.amount_agorot) == (
        owner.producer_id,
        "refund",
        -5000,
    )


def test_a_month_that_may_still_be_reported_gets_no_credit(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    """Nothing was charged for it yet: the booking comes off when it closes."""
    booking = book(db, owner, 1500)
    run()
    cancel(db, booking, CLOSED_ON)
    assert statement(db, owner).status == "sent"
    assert billing_month.credit_cancelled(db) == 0
    assert owes(db, owner) == 0


@pytest.mark.parametrize(
    "moment",
    [
        datetime(2027, 2, 28, 22, 5, tzinfo=timezone.utc),  # 1/3, 00:05 in Israel
        datetime(2027, 3, 31, 20, 55, tzinfo=timezone.utc),  # 31/3, 23:55
    ],
)
def test_a_booking_at_the_edge_of_its_month_is_credited_too(  # noqa: PLR0913
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
    moment,
):
    late = book(db, owner, 1500)
    late.occurred_at = moment
    db.commit()
    run()
    open_bills(CLOSED_ON)
    assert billing_month.close_summaries(db) == 1
    cancel(db, late, CLOSED_ON)
    assert billing_month.credit_cancelled(db) == 1


def test_a_change_of_one_agora_is_credited_and_no_change_is_not(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
    monkeypatch,
):
    close_march(db, owner, open_bills)
    month = statement(db, owner)
    for change, credited in ((0, False), (-1, True)):
        monkeypatch.setattr(billing_month, "_cancelled_since", lambda *_, c=change: c)
        assert billing_month._credit_statement(db, month) is credited
    assert adjustments(db, owner) == [("refund", -1)]


def test_every_month_whose_days_ended_is_closed_and_a_test_business_hides_none(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
):
    third = billed(db, name="מאפייה", email="bakery@farm.co.il")
    other = neighbour(db)
    for who in (owner, third):
        book(db, who, 1500)
    open_bills(APRIL)
    run()
    producer_of(db, owner).is_test = True  # flagged after its summary left
    db.commit()
    open_bills(CLOSED_ON)
    assert billing_month.close_summaries(db) == 2
    assert billing_month.close_summaries(db) == 0
    found = [rows_of(db, who.producer_id)[0][1] for who in (owner, other, third)]
    assert found == ["sent", "due", "due"]


# ---------- what came back ----------


def test_every_summary_that_came_back_is_counted_and_one_does_not_hide_another(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    monkeypatch,
):
    """The first is closed and stands. The next, with a report on another
    business's month and an amount the admin took off, goes again."""
    monkeypatch.setattr(billing_mail, "israel_today", lambda: APRIL)
    other, third = neighbour(db), billed(db, name="מאפייה", email="b@farm.co.il")
    event = book(db, third, 1500)
    book(db, owner, 1500)
    run()
    months = [statement(db, who) for who in (owner, other, third)]
    for number, month in enumerate(months):
        month.resend_email_id, month.bounces = f"re_{number}", 1
    months[0].status = "due"
    adjust(db, months[1], "manual", -100)
    reported = {"status": "open", "billable_event_id": event.id}
    adjust(db, months[2], "dispute", 0, **reported)
    for number in range(3):
        bounced(db, f"re_{number}")
    assert billing_mail.take_back_undelivered(db) == 3
    db.commit()
    assert [(row.status, row.bounces) for row in months] == [
        ("due", 2),
        ("draft", 2),
        ("sent", 2),
    ]


@pytest.mark.parametrize(("days_left", "found"), [(0, "draft"), (-1, "sent")])
def test_a_summary_goes_again_until_its_last_day_to_report(  # noqa: PLR0913
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
    monkeypatch,
    days_left,
    found,
):
    book(db, owner, 1500)
    run()
    month = statement(db, owner)
    month.resend_email_id = "re_1"
    day = month.dispute_until - timedelta(days=days_left)
    bounced(db, "re_1")
    monkeypatch.setattr(billing_mail, "israel_today", lambda: day)
    assert billing_mail.take_back_undelivered(db) == 1
    assert month.status == found


def test_every_bill_and_reminder_that_came_back_is_counted(
    db,
    owner,  # noqa: F811
    today,  # noqa: F811
):
    neighbour(db)
    close_march(db, owner, today)
    bills = db.query(BillingPaymentRequest).all()
    for column, expected in (("resend_email_id", 3), ("reminder_email_id", 4)):
        for number, bill in enumerate(bills):
            setattr(bill, column, f"{column}_{number}")
            bill.undelivered_at = None
            if column == "resend_email_id":
                bill.bounces, bill.reminder_email_id = 2, "an old reminder"
            else:
                bill.resend_email_id = f"arrived_{number}"
                bill.sent_at, bill.due_on = utc_now(), CLOSED_ON
                bill.reminded_on = REMINDED
            bounced(db, f"{column}_{number}")
        assert billing_mail.take_back_undelivered(db) == 2
        db.commit()
        assert [
            (bill.bounces, bill.reminder_email_id, bill.reminded_on) for bill in bills
        ] == [(expected, None, None)] * 2


# ---------- the account of a business that leaves ----------


def leave(db, who):
    billing_closing._close_months(db, producer_of(db, who))
    db.commit()


def draft(db, *who, mail):  # noqa: F811
    """A month that was summed up, and whose email did not leave."""
    mail["answer"] = "failed"
    run()
    mail["answer"] = "sent"
    mail["sent"].clear()
    return [statement(db, one) for one in who]


def test_who_leaves_is_told_of_its_last_month_with_no_link_to_a_page_that_is_gone(
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    book(db, owner, 900)  # 20 ₪: exactly the smallest charge
    [row] = draft(db, owner, mail=mail)
    leave(db, owner)
    waits = db.get(EmailOutbox, row.id)
    assert waits.to_email == "owner@farm.co.il"
    assert waits.subject == "מהמקור: הסיכום של מרץ 2027, 20 ₪"
    assert "נספרה הזמנה אחת בסכום של 900 ₪" in waits.body
    assert "dashboard" not in waits.body
    assert db.get(BillingLastLetter, row.id).email == "owner@farm.co.il"
    assert adjustments(db, owner) == []


def test_the_last_month_of_a_test_account_is_not_queued(
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    book(db, owner, 1500)
    [row] = draft(db, owner, mail=mail)
    owner.is_test = True
    db.commit()
    leave(db, owner)
    assert db.get(EmailOutbox, row.id) is None


def test_a_small_month_nobody_was_told_of_is_simply_never_told(
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    """15 ₪, and nothing was charged before: there is nothing to forgive."""
    book(db, owner, 800)
    [row] = draft(db, owner, mail=mail)
    leave(db, owner)
    assert (adjustments(db, owner), db.query(EmailOutbox).count()) == ([], 0)
    assert rows_of(db, owner.producer_id)[0] == (BILLED_FROM, "draft", 1500)


def test_leaving_changes_the_months_and_the_account_of_the_one_who_leaves(
    db,
    owner,  # noqa: F811
    open_bills,  # noqa: F811
    monkeypatch,
):
    """20 ₪ of a charged month are left: they are forgiven, and its bill ends."""
    other = neighbour(db, 0)
    theirs = book(db, other, 1500)
    close_march(db, owner, open_bills)
    pay(db, owner, 3500)
    cancel(db, theirs, CLOSED_ON)
    monkeypatch.setattr(billing_closing, "israel_today", lambda: CLOSED_ON)
    locked, hold = [], billing_account.lock_billing
    monkeypatch.setattr(
        billing_account,
        "lock_billing",
        lambda db, ref: (locked.append(ref), hold(db, ref))[1],
    )
    asked, prices_of = [], billing_track.price_list_for
    monkeypatch.setattr(
        billing_track,
        "price_list_for",
        lambda db, ref, day: (asked.append(ref), prices_of(db, ref, day))[1],
    )
    leave(db, owner)
    assert (owes(db, owner), owes(db, other)) == (0, 5000)
    assert billing_payments.open_request(db, owner.producer_id) is None
    assert set(locked) == set(asked) == {owner.producer_id}


def test_what_is_forgiven_is_written_on_the_month_it_is_about(
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    book(db, owner, 800)
    run()
    leave(db, owner)
    [row] = db.query(BillingAdjustment)
    assert (row.producer_id, row.producer_ref) == (owner.producer_id,) * 2
    assert (row.kind, row.amount_agorot) == ("manual", -1500)
    assert db.query(BillingLastLetter).count() == 0
    [march, *_] = db.query(BillingStatement).order_by(BillingStatement.month)
    assert (march.status, march.adjustment_agorot) == ("nothing_due", -1500)


def test_a_month_that_was_told_of_and_emptied_keeps_no_address(
    db,
    owner,  # noqa: F811
    mid_april,  # noqa: F811
    mail,  # noqa: F811
):
    """March was cancelled after its summary; April is what is told now."""
    event = book(db, owner, 1500)
    run()
    cancel(db, event, date(2027, 4, 10))
    book(db, owner, 1500, day=date(2027, 4, 5))
    leave(db, owner)
    [letter] = db.query(BillingLastLetter)
    assert db.get(BillingStatement, letter.statement_id).month == APRIL


@pytest.mark.parametrize(
    ("owed", "taken", "left"),
    [(1000, [-1000], []), (1, [-1], []), (2001, [-1000, -1000], [-1])],
)
def test_only_what_is_owed_is_forgiven_and_the_rest_is_a_credit(
    monkeypatch, owed, taken, left
):
    months = [
        SimpleNamespace(
            id=number,
            month=date(2027, number, 1),
            producer_id=7,
            producer_ref=7,
            total_agorot=1000,
            adjustment_agorot=0,
            status="sent",
        )
        for number in (3, 4)
    ]
    credits, asked, added = [], [], []
    monkeypatch.setattr(
        billing_month,
        "refresh_total",
        lambda _db, row: setattr(row, "total_agorot", 1000 + row.adjustment_agorot),
    )
    monkeypatch.setattr(billing_payments, "last_charge", lambda _db, ref: ref)
    monkeypatch.setattr(
        billing_account,
        "add_account_entry",
        lambda _db, _charge, *, amount, **_: credits.append(amount),
    )
    monkeypatch.setattr(
        billing_payments, "refresh_request", lambda db, ref: asked.append((db, ref))
    )
    db = SimpleNamespace(add=added.append)
    billing_closing._forgive(db, SimpleNamespace(id=7), months, owed)
    assert [row.amount_agorot for row in added] == taken
    assert credits == left
    assert asked == [(db, 7)] * len(left)


# ---------- the last summary, after the page is gone ----------


@pytest.mark.parametrize("deleted", [False, True])
def test_the_older_month_is_told_first(db, owner, monkeypatch, deleted):  # noqa: F811
    module, send = (
        (billing_closing, billing_closing.send_last_summaries)
        if deleted
        else (billing_month, billing_month.send_summaries)
    )
    ref, months = owner.producer_id, [date(2027, m, 1) for m in (3, 1, 4, 2)]
    ids = {
        drafted(db, None if deleted else ref, 5000, month, producer_ref=ref).id: month
        for month in months
    }
    order = []
    monkeypatch.setattr(
        module,
        "_send_last" if deleted else "_send_statement",
        lambda _db, one: order.append(ids[one]) or True,
    )
    assert send(db) == 4
    assert order == sorted(months)


@pytest.fixture
def gone(db, owner, switched_on, mail, monkeypatch):  # noqa: F811
    """Two pages that were deleted; the last summary of each still waits."""
    other = neighbour(db)
    book(db, owner, 1500)
    rows = draft(db, owner, other, mail=mail)
    for row, who in zip(rows, (owner, other)):
        db.add(BillingLastLetter(statement_id=row.id, email=who.email, business="משק"))
        row.producer_id = None
    db.commit()
    post = SimpleNamespace(rows=rows, sent=[], answer="sent")

    def send(to, subject, body, *, kind, test_cause):
        post.sent.append((to, subject, body, kind, test_cause))
        return post.answer

    monkeypatch.setattr(billing_closing, "send_email_result", send)
    return post


def test_every_last_summary_leaves_once_and_is_counted(db, gone):
    gone.answer = "failed"
    assert billing_closing.send_last_summaries(db) == 0
    gone.answer = "sent"
    gone.sent.clear()
    # An email of somebody else in the queue holds nothing.
    db.add(EmailOutbox(kind="other", to_email="a@b.co.il", subject="א", body="ב"))
    db.commit()
    assert billing_closing.send_last_summaries(db) == 2
    assert [row.status for row in gone.rows] == ["sent", "sent"]
    assert sorted((to, kind, test) for to, _, _, kind, test in gone.sent) == [
        ("neighbour@farm.co.il", billing_closing.BILLING_LAST_KIND, False),
        ("owner@farm.co.il", billing_closing.BILLING_LAST_KIND, False),
    ]
    for _, subject, body, *_ in gone.sent:
        assert subject == "מהמקור: הסיכום של מרץ 2027, 50 ₪"
        assert body.startswith("שלום משק") and "dashboard" not in body
    assert billing_closing.send_last_summaries(db) == 0


def test_a_last_summary_goes_only_while_it_waits_and_has_something_in_it(db, gone):
    first, second = gone.rows
    first.status = "sent"
    first.sent_at, first.dispute_until = utc_now(), APRIL
    second.adjustment_agorot, second.total_agorot = -second.total_agorot, 0
    db.commit()
    assert billing_closing._send_last(db, first.id) is False
    assert billing_closing._send_last(db, uuid4()) is False
    assert billing_closing.send_last_summaries(db) == 0
    assert gone.sent == []


def test_after_the_last_try_and_with_no_address_there_is_no_letter(db, gone):
    row = gone.rows[0]
    row.bounces = billing_closing.LAST_TRIES - 1
    assert billing_closing._letter_again(db, row) is not None
    row.bounces = billing_closing.LAST_TRIES
    assert billing_closing._letter_again(db, row) is None
    row.bounces = 0
    db.delete(db.get(BillingLastLetter, row.id))
    db.flush()
    assert billing_closing._letter_again(db, row) is None
    db.commit()
    assert billing_closing.send_last_summaries(db) == 1  # only the other one


def test_the_address_is_kept_until_the_last_try(db, gone):
    given_up, still_tried = gone.rows
    given_up.bounces = billing_closing.LAST_TRIES
    still_tried.bounces = billing_closing.LAST_TRIES - 1
    db.commit()
    assert billing_closing.forget_addresses(db, utc_now()) == 1
    [kept] = db.query(BillingLastLetter)
    assert kept.statement_id == still_tried.id
