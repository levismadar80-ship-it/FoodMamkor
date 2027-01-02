"""
Module:   _billing_life (shared by tests, not collected)
Purpose:  One business's billing, played as it would run: the real daily job,
          the real services and routes, one clock for all of them, and every
          email caught at its last step. The switches that hold billing are
          opened here for the test only.
Does NOT: say what is right. test_billing_register.py (every state with every
          event) and test_billing_sequences.py (random order) do.
Related:  test_meh3180_monthly_summary.py (`billed`), _sequences_common.py
History:  MEH-3180 (creation)
"""

import sys
from datetime import date, datetime, timezone
from uuid import uuid4

import app.services.email as email_module
import conftest
import tests.conftest
from app import pricing
from app.models.billing import BillableEvent
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.models.email_events import EmailEvent
from app.rate_limit import limiter
from app.services import (
    billing_account,
    billing_bills,
    billing_ledger,
    billing_month,
    billing_objection,
    billing_payments,
    capabilities,
    email_outbox,
)
from app.services.billing_payments import Payment
from conftest import auth_header, make_user
from test_meh3180_monthly_summary import billed

SHEKEL = 100
# Never held by the frozen clock: a sign-up for a workshop far ahead.
FAR_AHEAD = date(2028, 6, 1)


def _day(at):
    return datetime(at.year, at.month, at.day, 8, tzinfo=timezone.utc)


def switch_on(monkeypatch):
    """Everything pricing.py holds back, for this test only."""
    for name, value in {
        "BILLING_NOTICES_OPEN": True,
        "PAYMENT_REQUESTS_OPEN": True,
        "DEBT_STOPS_ORDERS": True,
        "BILLING_PHASE": "billing",
        "LAUNCH_OVER_FROM": date(2020, 1, 1),
        "CHARGING_FROM": date(2020, 1, 1),
    }.items():
        monkeypatch.setattr(pricing, name, value)
    monkeypatch.setattr("app.config.settings.resend_webhook_secret", "whsec_x")

    def of(kind):
        return lambda facts: (kind, f"{facts.business} {facts.amount_agorot}")

    # Stand-ins: the real words wait for Sapir.
    monkeypatch.setattr(billing_bills, "BILL_WORDS", of("bill"))
    monkeypatch.setattr(billing_bills, "REMINDER_WORDS", of("reminder"))


class Post:
    """Every email that leaves, at the last step before Resend."""

    def __init__(self, monkeypatch):
        self.sent = []  # (kind, subject, body, Resend's id), since the last look
        self.log = []  # (day, kind, id), all of them
        self.works = True
        self.day = None
        self._count = 0
        monkeypatch.setattr(email_module, "_deliver", self._deliver)

    def _deliver(  # noqa: PLR0913 — email._deliver's own arguments
        self, to, subject, body, html, reply_to, headers=None, kind=None, sender=None
    ):
        email_module._last_send.email_id = None
        if not self.works:
            return "failed"
        self._count += 1
        email_id = f"re_{self._count}"
        email_module._last_send.email_id = email_id
        self.sent.append((kind, subject, body, email_id))
        self.log.append((self.day, kind, email_id))
        return "sent"


class Life:
    def __init__(self, db, monkeypatch, client, admin, post):
        self.db, self.client, self.admin, self.post = db, client, admin, post
        self._patch = monkeypatch
        tag = uuid4().hex[:8]
        self.owner = billed(db, email=f"owner-{tag}@farm.co.il")
        self.ref = self.owner.producer_id
        self.alive = True
        self._payments = 0

    # ---------- the clock ----------

    def go(self, day):
        """The same day for every billing module, in Israel."""
        self.day = self.post.day = day
        at = _day(day)
        for name, module in list(sys.modules.items()):
            if not name.startswith("app.services.billing_") and module is not (
                capabilities
            ):
                continue
            clocks = (("utc_now", at), ("_now", at), ("israel_today", day))
            for clock, answer in clocks:
                if hasattr(module, clock):
                    self._patch.setattr(module, clock, lambda a=answer: a)

    def morning(self):
        """The daily job, and the round of the mail queue after it."""
        billing_month.run_billing_month_job()
        email_outbox.dispatch_due(self.db)
        self.db.commit()
        self.db.expire_all()

    # ---------- what there is ----------

    def statements(self):
        self.db.expire_all()
        return (
            self.db.query(BillingStatement)
            .filter_by(producer_ref=self.ref)
            .order_by(BillingStatement.month)
            .all()
        )

    def bills(self):
        self.db.expire_all()
        return (
            self.db.query(BillingPaymentRequest)
            .filter_by(producer_ref=self.ref)
            .order_by(BillingPaymentRequest.created_at)
            .all()
        )

    def open_bill(self):
        return next((b for b in self.bills() if b.status == "open"), None)

    def entries(self, *kinds):
        self.db.expire_all()
        rows = self.db.query(BillingAccountEntry).filter_by(producer_ref=self.ref)
        if kinds:
            rows = rows.filter(BillingAccountEntry.kind.in_(kinds))
        return rows.order_by(BillingAccountEntry.created_at).all()

    def adjustments(self, kind, status=None):
        rows = self.db.query(BillingAdjustment).filter_by(
            producer_ref=self.ref, kind=kind
        )
        if status:
            rows = rows.filter_by(status=status)
        return rows.order_by(BillingAdjustment.created_at).all()

    def bookings(self, status="counted"):
        return (
            self.db.query(BillableEvent)
            .filter_by(producer_ref=self.ref, status=status)
            .order_by(BillableEvent.created_at)
            .all()
        )

    def owes(self):
        self.db.expire_all()
        return billing_account.balance(self.db, self.ref)

    def stopped(self):
        self.db.commit()
        return self.alive and capabilities.orders_stopped(self.db, self.ref)

    # ---------- what customers and the business do ----------

    def book(self, shekels, day, *, signup=False, hour=9):
        """A sign-up is counted when it is made, for a workshop far ahead; an
        order when it is handed over."""
        base = shekels * SHEKEL
        row = BillableEvent(
            producer_id=self.ref,
            producer_ref=self.ref,
            kind="experience_registration" if signup else "product_order",
            source_id=uuid4(),
            occurred_at=datetime(
                day.year, day.month, day.day, hour, tzinfo=timezone.utc
            ),
            quantity=1,
            base_amount_agorot=base,
            fee_agorot=base * 5 // 100,
            price_list_version=pricing.price_list_on(day).version,
            status="counted",
            item_date=FAR_AHEAD if signup else None,
        )
        self.db.add(row)
        self.db.commit()
        return row

    def called_off(self, row):
        """A sign-up is cancelled, or an order turns out not to have happened."""
        if row.item_date:
            billing_ledger.void(
                self.db, kind=row.kind, source_id=row.source_id, item_date=FAR_AHEAD
            )
        else:
            billing_ledger.take_back(self.db, row.kind, row.source_id)
        self.db.commit()

    def report(self, statement, row, refunded=None):
        return self.client.post(
            f"/producers/me/billing/statements/{statement.id}/reports",
            json={
                "event_id": str(row.id),
                "reason": "אף אחד לא הגיע לאסוף",
                "refunded_agorot": refunded,
            },
            headers=auth_header(self.owner),
        )

    def object(self, statement, booking=None):
        try:
            return billing_objection.object_to_bill(
                self.db, statement, "ההזמנה הזאת לא שלי", booking=booking
            )
        finally:
            self.db.commit()

    # ---------- what the admin does ----------

    def answer(self, report, accept):
        return self._admin(
            f"/admin/billing/reports/{report.id}/answer",
            {"accept": accept, "answer": "דיברנו עם הלקוח ובדקנו"},
        )

    def lower(self, statement, agorot):
        return self._admin(
            f"/admin/billing/statements/{statement.id}/lower",
            {
                "amount_agorot": agorot,
                "reason": "סוכם בטלפון",
                "seen_total_agorot": statement.total_agorot,
            },
        )

    def pay(self, agorot):
        self._payments += 1
        row, _ = billing_payments.record_payment(
            self.db,
            self.ref,
            Payment(agorot, self.day, "transfer", f"P-{self._payments}"),
        )
        self.db.commit()
        return row

    def take_payment_back(self, payment_id):
        return self._admin(f"/admin/billing/payments/{payment_id}/reverse", None)

    def delete_page(self):
        done = self.client.delete(
            f"/admin/producers/{self.ref}", headers=auth_header(self.admin)
        )
        assert done.status_code in (200, 204), done.text
        self.alive = False
        self.db.expire_all()
        email_outbox.dispatch_due(self.db)

    def _admin(self, path, body):
        return self.client.post(path, json=body, headers=auth_header(self.admin))

    # ---------- the mail service ----------

    def came_back(self, email_id):
        """Resend says that this email did not arrive, today."""
        self.db.add(
            EmailEvent(
                svix_id=f"bounce-{email_id}",
                event_type="email.bounced",
                resend_email_id=email_id,
                created_at=_day(self.day),
            )
        )
        self.db.commit()


def new_life(db, monkeypatch, client):
    """One business on 1/3/2027, everything switched on, and its admin."""
    monkeypatch.setattr(limiter, "enabled", False)
    # Hashing a password for every business was most of the run. pytest loads
    # conftest.py under two names, and tests import from both.
    for copy in (conftest, tests.conftest):
        monkeypatch.setattr(copy, "hash_password", lambda _: "x")
    switch_on(monkeypatch)
    boss = make_user(db, email=f"boss-{uuid4().hex[:8]}@example.com", role="admin")
    return Life(db, monkeypatch, client, boss, Post(monkeypatch))
