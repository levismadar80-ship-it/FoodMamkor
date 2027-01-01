"""
Module:   _billing_steps (shared by tests, not collected)
Purpose:  How to bring one business to each state of its March bill, and how
          each event is played on it. The table of what must happen is
          billing_register.py; test_billing_register.py puts the two together.
Related:  _billing_life.py (the business and its clock)
History:  MEH-3180 (creation)
"""

from datetime import date

from app.services.billing_objection import ObjectionRefused, answer_objection
from app.services.billing_payments import PaymentRefused

MARCH = date(2027, 3, 10)
TOLD = date(2027, 4, 1)
CLOSED = date(2027, 4, 16)  # the day after the last day to report
REMINDED = date(2027, 5, 2)  # the first working day after the last day to pay
STOPPED = date(2027, 5, 17)  # 14 days after the reminder, and one

# ---------- the states of one month's bill ----------


def not_told(life):
    """March: a workshop sign-up of 900 ₪ and an order of 600 ₪, so 50 ₪."""
    life.post.works = False
    life.signup = life.book(900, MARCH, signup=True)
    life.order = life.book(600, MARCH, hour=10)
    life.go(TOLD)
    life.morning()
    life.post.works = True


def told(life):
    not_told(life)
    life.morning()


def reported(life):
    told(life)
    assert life.report(life.statements()[0], life.order).status_code == 200


def charged(life):
    """The month closed, and the bill's email did not leave."""
    told(life)
    life.go(CLOSED)
    life.post.works = False
    life.morning()
    life.post.works = True


def billed(life):
    told(life)
    life.go(CLOSED)
    life.morning()


def part_paid(life):
    billed(life)
    life.pay(1000)
    life.morning()


def reminded(life):
    billed(life)
    life.go(REMINDED)
    life.morning()


def stopped(life):
    reminded(life)
    life.go(STOPPED)
    life.morning()


def objected(life):
    reminded(life)
    life.object(life.statements()[0])


def paid(life):
    billed(life)
    life.pay(5000)
    life.morning()


def paid_late(life):
    reminded(life)
    life.pay(5000)
    life.go(STOPPED)
    life.morning()


def lowered_to_nothing(life):
    told(life)
    assert life.lower(life.statements()[0], 5000).status_code == 204
    life.go(CLOSED)
    life.morning()


STATES = {
    f.__name__: f
    for f in (
        not_told,
        told,
        reported,
        charged,
        billed,
        part_paid,
        reminded,
        stopped,
        objected,
        paid,
        paid_late,
        lowered_to_nothing,
    )
}

# When the state's own time runs out: the next day on which something is due.
NEXT_DAY = {
    "not_told": CLOSED,
    "told": CLOSED,
    "reported": CLOSED,
    "charged": REMINDED,
    "billed": REMINDED,
    "part_paid": REMINDED,
    "reminded": STOPPED,
    "stopped": date(2027, 7, 1),
    "objected": STOPPED,
    "paid": REMINDED,
    "paid_late": date(2027, 7, 1),
    "lowered_to_nothing": REMINDED,
}

# ---------- the events ----------


class CannotHappen(Exception):
    """There is nothing here for this event to happen to."""


def _said(response):
    if response.status_code < 300:
        return None
    return response.json()["detail"]["code"]


def _tried(call, refusal):
    try:
        call()
    except refusal as exc:
        return exc.code
    return None


def _waiting(life, kind):
    found = life.adjustments(kind, "open")
    if not found:
        raise CannotHappen
    return found[0]


def nothing(life):
    pass


def time_runs_out(life):
    life.go(NEXT_DAY[life.state])


def signup_cancelled(life):
    life.called_off(life.signup)


def order_did_not_happen(life):
    life.called_off(life.order)


def another_booking(life):
    """In the month that runs now: it belongs to the next summary."""
    life.book(1500, life.day)


def business_reports(life):
    return _said(life.report(life.statements()[0], life.signup))


def business_reports_a_refund(life):
    return _said(life.report(life.statements()[0], life.signup, refunded=10000))


def admin_accepts_the_report(life):
    return _said(life.answer(_waiting(life, "dispute"), True))


def admin_rejects_the_report(life):
    return _said(life.answer(_waiting(life, "dispute"), False))


def admin_lowers(life):
    return _said(life.lower(life.statements()[0], 1000))


def business_objects(life):
    return _tried(lambda: life.object(life.statements()[0]), ObjectionRefused)


def objection_accepted(life):
    row = _waiting(life, "objection")
    answer_objection(life.db, row, answer="צודקים", booking=life.order)
    life.db.commit()


def objection_rejected(life):
    answer_objection(life.db, _waiting(life, "objection"), answer="בדקנו, הסכום נכון")
    life.db.commit()


def pays_all(life):
    return _tried(lambda: life.pay(max(life.owes(), 100)), PaymentRefused)


def pays_a_part(life):
    return _tried(lambda: life.pay(1000), PaymentRefused)


def payment_taken_back(life):
    payments = life.entries("payment")
    if not payments:
        raise CannotHappen
    return _said(life.take_payment_back(payments[-1].id))


def _bounce(life, kind):
    ids = [email_id for _, sent, email_id in life.post.log if sent == kind]
    if not ids:
        raise CannotHappen
    life.came_back(ids[-1])


def summary_came_back(life):
    _bounce(life, "billing_month")


def bill_came_back(life):
    _bounce(life, "billing_bill")


def reminder_came_back(life):
    _bounce(life, "billing_bill_reminder")


def page_deleted(life):
    life.delete_page()


EVENTS = {
    f.__name__: f
    for f in (
        nothing,
        time_runs_out,
        signup_cancelled,
        order_did_not_happen,
        another_booking,
        business_reports,
        business_reports_a_refund,
        admin_accepts_the_report,
        admin_rejects_the_report,
        admin_lowers,
        business_objects,
        objection_accepted,
        objection_rejected,
        pays_all,
        pays_a_part,
        payment_taken_back,
        summary_came_back,
        bill_came_back,
        reminder_came_back,
        page_deleted,
    )
}

# ---------- what it came to ----------


def _shekels(agorot):
    return f"{agorot / 100:g}"


def seen(life):
    """How things stand, in one line a person can read."""
    month = life.statements()[0]
    waits = life.adjustments("dispute", "open") or life.adjustments("objection", "open")
    parts = [
        f"{month.status} {_shekels(month.total_agorot)}" + (", held" if waits else ""),
        f"owes {_shekels(life.owes())}",
    ]
    bill = life.open_bill()
    if bill:
        how = "not sent"
        if bill.sent_at:
            how = f"pay by {bill.due_on:%d.%m}"
        # A part payment replaces the bill, not the debt nor its reminder.
        told = [
            b.reminded_on
            for b in life.bills()
            if b.reminded_on and b.charged_through_agorot == bill.charged_through_agorot
        ]
        if told:
            how += f", reminded {min(told):%d.%m}"
        parts.append(f"bill {_shekels(bill.amount_agorot)} {how}")
    if life.stopped():
        parts.append("ORDERS STOPPED")
    return " | ".join(parts)


def play(life, state, event):
    """One cell of the table: what was refused, how it stands after the next
    run of the daily job, and the emails that left."""
    life.state = state
    life.go(MARCH)
    STATES[state](life)
    life.post.sent.clear()
    refusal = EVENTS[event](life)
    life.morning()
    parts = [f"refused {refusal}"] if refusal else []
    parts.append(seen(life))
    left = " + ".join(kind.removeprefix("billing_") for kind, *_ in life.post.sent)
    return " | ".join(parts) + (f" => {left}" if left else "")
