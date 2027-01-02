"""Random sequences on what one business owes: bookings, cancellations,
reports, objections, payments, payments taken back, emails that come back, the
page deleted, and days that pass. How it plays: tests/_sequences_common.py;
every sequence starts from one of the states of _billing_steps.py. MEH-3180.

What a business was promised, whatever the order of the steps:

1. A month is never charged more than the last summary it was sent, nor before
   its fourteen days to report are over.
2. What it owes is what it was charged, less what came off and what it paid.
3. One bill is open at most, for exactly what is owed, and none under 20 ₪.
4. A reminder comes once for a debt, at least fifteen days after its bill.
5. New paid orders stop only fifteen days or more after a reminder of a debt
   that was not covered since.
6. No summary, bill or reminder leaves on Shabbat or a festival, nor a bill or
   a reminder after the page was deleted.

The same rules are counted here from the emails that left and from what this
file did, never from the dates billing wrote for itself.
"""

from datetime import timedelta

import pytest
from _billing_life import Life, new_life
from _billing_steps import MARCH, STATES
from _sequences_common import RUNS, play_part, reached
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.models.email_outbox import EmailOutbox
from app.models.utc_datetime import as_utc
from app.services import billing_month
from app.services.billing_objection import ObjectionRefused, answer_objection
from app.services.billing_payments import PaymentRefused
from app.services.hebrew_calendar import is_rest_day
from app.utils.clock import ISRAEL_TZ
from hypothesis import settings
from hypothesis import strategies as st
from hypothesis.stateful import (
    RuleBasedStateMachine,
    initialize,
    precondition,
    rule,
)

SMALLEST = 2000  # agorot: a smaller debt is not asked for
FOURTEEN, FIVE = timedelta(days=14), timedelta(days=5)
MONTH, BILL = "billing_month", "billing_bill"
REMINDER, LAST = "billing_bill_reminder", "billing_last_month"
ROWS = (BillingAdjustment, BillingAccountEntry, BillingPaymentRequest)


class Debt:
    """An email about a debt: when it left, and what was charged by then."""

    def __init__(self, day, through):
        self.day, self.through = day, through


def machine_for(db, monkeypatch, client, states):
    first = new_life(db, monkeypatch, client)
    _billing_row(db, first).delete()
    db.commit()

    class OneBusiness(RuleBasedStateMachine):
        def __init__(self):
            super().__init__()
            self.life = Life(db, monkeypatch, client, first.admin, first.post)
            self.life.post.works = True
            self.life.post.sent.clear()
            self.life.post.log.clear()
            self.told = {}  # month -> (the day its last summary left, its sum)
            self.charged = set()  # the months that were charged
            self.paid = 0
            self.mails = {}  # email id -> (kind, the day it left)
            self.bills, self.reminders = {}, {}  # email id -> Debt
            self.back = set()
            self.steps = 0

        @initialize(state=st.sampled_from(sorted(states)))
        def begin(self, state):
            self.life.go(MARCH)
            STATES[state](self.life)
            self.paid = sum(-e.amount_agorot for e in self.life.entries("payment"))
            self._look(after_the_job=False)

        # ---------- what this file knows, from the emails alone ----------

        def _read_the_mail(self):
            post = self.life.post
            sent = post.sent[:]
            days = post.log[len(post.log) - len(sent) :]
            post.sent.clear()
            today = {}
            for (kind, subject, body, email_id), (day, *_) in zip(
                sent, days, strict=True
            ):
                self.mails[email_id] = kind, day
                today.setdefault(day, []).append(kind)
                if kind in (MONTH, BILL, REMINDER):
                    assert not is_rest_day(day), f"{kind} left on {day}"
                if kind in (MONTH, LAST):
                    self._summary(subject, day)
                if kind in (BILL, REMINDER):
                    assert self.life.alive, f"{kind} after the page was deleted"
                    self._debt(kind, int(body.split()[-1]), day, email_id)
            for day, kinds in today.items():
                assert not {BILL, REMINDER} <= set(kinds), f"both left on {day}"

        def _summary(self, subject, day):
            for month in self.life.statements():
                words = billing_month.month_words(billing_month.month_of(month))
                if words in subject:
                    agorot = round(float(subject.split()[-2].replace(",", "")) * 100)
                    self.told[month.id] = (day, agorot)
                    return
            raise AssertionError(f"no month for \"{subject}\"")

        def _debt(self, kind, agorot, day, email_id):
            if kind == BILL:
                assert agorot >= SMALLEST
                [through] = [
                    b.charged_through_agorot
                    for b in self.life.bills()
                    if b.resend_email_id == email_id
                ]
                self.bills[email_id] = Debt(day, through)
                return
            [through] = [
                b.charged_through_agorot
                for b in self.life.bills()
                if b.reminder_email_id == email_id
            ]
            asked = [b.day for b in self.bills.values() if b.through == through]
            assert asked and min(asked) + FOURTEEN < day, f"reminded on {day}: {asked}"
            again = [r.day for r in self.reminders.values() if r.through == through]
            assert not again, f"reminded on {again} and on {day}"
            self.reminders[email_id] = Debt(day, through)

        def _forget_what_was_covered(self):
            """A debt that was paid is over, with its bill and its reminder."""
            came_in = self.paid - sum(
                e.amount_agorot for e in self.life.entries("credit")
            )
            for debts in (self.bills, self.reminders):
                for email_id, debt in list(debts.items()):
                    if debt.through - came_in < SMALLEST:
                        del debts[email_id]

        # ---------- what must hold after every step ----------

        def _look(self, *, after_the_job):
            life = self.life
            self._read_the_mail()
            self._the_months()
            charges = sum(e.amount_agorot for e in life.entries("charge"))
            credits = -sum(e.amount_agorot for e in life.entries("credit"))
            owes = life.owes()
            assert 0 <= credits <= charges
            assert owes == charges - credits - self.paid
            self._forget_what_was_covered()
            waiting = [b for b in life.bills() if b.status == "open"]
            assert len(waiting) <= 1
            if after_the_job and not is_rest_day(life.day):
                asked = [b.amount_agorot for b in waiting]
                assert asked == ([owes] if owes >= SMALLEST else []), (asked, owes)
            if life.stopped():
                reached["orders stopped"] += 1
                days = [r.day for r in self.reminders.values()]
                assert days and min(days) + FOURTEEN < life.day, f"stopped: {days}"
            self.steps += 1

        def _the_months(self):
            charge_of = {e.source: e for e in self.life.entries("charge")}
            for month in self.life.statements():
                charge = charge_of.get(str(month.id))
                if charge is None:
                    continue
                assert month.id in self.told, "charged, and never told"
                day, agorot = self.told[month.id]
                if month.id not in self.charged:
                    assert charge.amount_agorot <= agorot, "charged more than told"
                    assert day + FOURTEEN < charge.happened_on, "charged too early"
                    self.charged.add(month.id)
                assert month.total_agorot <= agorot

        def _did(self, what, response=None):
            """`response`: of a route. A refusal is fine, a crash is not."""
            if response is not None:
                assert response.status_code < 500, response.text
                if response.status_code >= 300:
                    return self._look(after_the_job=False)
            reached[what] += 1
            return self._look(after_the_job=False)

        # ---------- days pass, and the job runs ----------

        @rule(
            days=st.sampled_from([0, 1, 2, 13, 14, 15, 16, 31]),
            works=st.sampled_from([True, True, False]),
        )
        def days_pass(self, days, works):
            self.life.post.works = works
            self.life.go(self.life.day + timedelta(days=days))
            self.life.morning()
            self.life.post.works = True
            self._look(after_the_job=True)

        # ---------- customers ----------

        @precondition(lambda self: self.life.alive)
        @rule(shekels=st.sampled_from([300, 900, 1500]), signup=st.booleans())
        def a_booking(self, shekels, signup):
            self.life.book(shekels, self.life.day, signup=signup)
            self._did("booked")

        @precondition(lambda self: self.life.bookings())
        @rule(data=st.data())
        def a_booking_is_cancelled(self, data):
            before = len(self.life.entries("credit"))
            self.life.called_off(data.draw(st.sampled_from(self.life.bookings())))
            self.life.morning()
            if len(self.life.entries("credit")) > before:
                reached["credited after the close"] += 1
            self._look(after_the_job=True)

        # ---------- the business ----------

        @precondition(lambda self: self.life.alive and self._can_be_reported())
        @rule(data=st.data(), refunded=st.sampled_from([None, 5000]))
        def reports(self, data, refunded):
            month, row = data.draw(st.sampled_from(self._can_be_reported()))
            self._did("reported", self.life.report(month, row, refunded))

        def _can_be_reported(self):
            """Every booking with the summary of its month. A month that was
            closed is refused, so an open one goes first."""
            pairs = [
                (month, row)
                for month in self.life.statements()
                for row in self.life.bookings()
                if billing_month.month_of(month) == month_of_booking(row)
            ]
            return [p for p in pairs if p[0].status == "sent"] or pairs

        @precondition(lambda self: self.life.alive and self.life.open_bill())
        @rule(data=st.data())
        def objects(self, data):
            try:
                self.life.object(data.draw(st.sampled_from(self.life.statements())))
            except ObjectionRefused:
                return
            self._did("objected")

        @precondition(lambda self: self.life.entries("charge"))
        @rule(part=st.sampled_from([1, 1, 2, 5]))
        def pays(self, part):
            self._pays(max(self.life.owes() // part, 100))

        @precondition(lambda self: self.life.stopped())
        @rule()
        def a_stopped_business_pays_it_all(self):
            self._pays(self.life.owes())
            assert not self.life.stopped(), "paid it all and still stopped"

        def _pays(self, agorot):
            was_stopped = self.life.stopped()
            try:
                self.life.pay(agorot)
            except PaymentRefused:
                return
            self.paid += agorot
            if was_stopped and not self.life.stopped():
                reached["opened by a payment"] += 1
            self._did("paid")

        # ---------- the admin ----------

        @precondition(lambda self: self.life.adjustments("dispute", "open"))
        @rule(data=st.data(), accept=st.booleans())
        def answers_a_report(self, data, accept):
            waiting = self.life.adjustments("dispute", "open")
            report = data.draw(st.sampled_from(waiting))
            self._did("answered", self.life.answer(report, accept))

        @precondition(lambda self: self.life.adjustments("objection", "open"))
        @rule(accept=st.booleans())
        def answers_an_objection(self, accept):
            [objection, *_] = self.life.adjustments("objection", "open")
            lower = {"lower_by": 1000, "about_no_booking": True} if accept else {}
            try:
                answer_objection(db, objection, answer="בדקנו", **lower)
            except ObjectionRefused:
                db.rollback()
                return
            db.commit()
            self._did("answered an objection")

        @precondition(lambda self: self.life.statements())
        @rule(data=st.data(), agorot=st.sampled_from([1000, 3500]))
        def lowers(self, data, agorot):
            month = data.draw(st.sampled_from(self.life.statements()))
            self._did("lowered", self.life.lower(month, agorot))

        @precondition(lambda self: set(self._payments()) - self.back)
        @rule(data=st.data())
        def takes_a_payment_back(self, data):
            payments = self._payments()
            row = data.draw(
                st.sampled_from([p for p in payments if p not in self.back])
            )
            done = self.life.take_payment_back(row)
            assert done.status_code == 204, done.text
            self.back.add(row)
            self.paid -= payments[row]
            self._did("took a payment back")

        def _payments(self):
            return {e.id: -e.amount_agorot for e in self.life.entries("payment")}

        @precondition(lambda self: self.life.alive and self.steps > 5)
        @rule()
        def the_page_is_deleted(self):
            self.life.delete_page()
            self._did("deleted")

        # ---------- the mail service ----------

        def _on_the_way(self):
            """A mail server gives up within five days (RFC 5321, 4.5.4.1), so
            an older email does not come back any more. In the order they left:
            by id, «re_10» would come before «re_9», and the same sequence
            would not play the same way twice."""
            return {
                i: kind
                for i, (kind, day) in self.mails.items()
                if kind in (MONTH, BILL, REMINDER) and self.life.day - day <= FIVE
            }

        @precondition(lambda self: self._on_the_way())
        @rule(data=st.data())
        def an_email_comes_back(self, data):
            came = self._on_the_way()
            kind = data.draw(st.sampled_from(sorted(set(came.values()))))
            email_id = data.draw(st.sampled_from([i for i in came if came[i] == kind]))
            self.mails.pop(email_id)
            self.life.came_back(email_id)
            self.life.morning()
            self.bills.pop(email_id, None)
            self.reminders.pop(email_id, None)
            reached[f"{kind} came back"] += 1
            self._look(after_the_job=True)

        def teardown(self):
            """The next sequence runs the same job, so this one leaves it."""
            db.rollback()
            ref = {"producer_ref": self.life.ref}
            for model in (*ROWS, BillingStatement, BillableEvent):
                db.query(model).filter_by(**ref).delete()
            _billing_row(db, self.life).delete()
            db.query(EmailOutbox).delete()
            db.commit()

    return OneBusiness


def month_of_booking(row):
    day = as_utc(row.occurred_at).astimezone(ISRAEL_TZ)
    return billing_month.Month(day.year, day.month)


def _billing_row(db, life):
    return db.query(BusinessBilling).filter_by(producer_id=life.ref)


# What each run starts from, and what its sequences must get to. Without the
# second a run in which every step was refused would keep every promise and prove
# nothing. Three runs, so each event is reached many times and not by luck.
PLAYS = {
    "a summary": (
        {"not_told", "told", "reported"},
        {"reported", "answered", "lowered", "deleted", "billing_month came back"},
    ),
    "a bill": (
        {
            "charged",
            "billed",
            "part_paid",
            "objected",
            "paid",
            "paid_late",
            "lowered_to_nothing",
        },
        {
            "credited after the close",
            "took a payment back",
            "objected",
            "answered an objection",
            "billing_bill came back",
        },
    ),
    "a late debt": (
        {"reminded", "stopped"},
        {"orders stopped", "opened by a payment", "billing_bill_reminder came back"},
    ),
}


def test_every_state_is_played():
    assert set().union(*(states for states, _ in PLAYS.values())) == set(STATES)


# Two parts, so neither nears the 60 s CI gives one test (38 s on 31/12). These
# two seeds get to everything PLAYS asks for, in all three plays.
@pytest.mark.parametrize("part", (4, 5))
@pytest.mark.parametrize("play", PLAYS)
def test_any_sequence_keeps_every_promise(client, db, monkeypatch, play, part):
    states, must_reach = PLAYS[play]
    reached.clear()
    play_part(
        machine_for(db, monkeypatch, client, states),
        part,
        settings(RUNS, max_examples=30, stateful_step_count=12),
    )
    print("REACHED", sorted(reached.items()))
    missing = must_reach - set(reached)
    assert not missing, f"no sequence reached: {sorted(missing)}"
