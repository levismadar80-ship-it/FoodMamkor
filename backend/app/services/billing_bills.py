# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_bills
Purpose:  Emails a business its open bill, and one reminder after the last day
          to pay (MEH-3180, business terms §4 «unpaid»). The days to pay start
          only when the email left.
Touches:  billing_payment_requests (sent_at, due_on, reminded_on and the two
          email ids); sends through Resend. Commits once per bill.
Does NOT: hold the words: BILL_WORDS and REMINDER_WORDS are None until Sapir
          approves them, and then nothing leaves (pricing.SWITCH_ON_BLOCKERS
          «owner-approves-the-bill-and-reminder-emails»). Does NOT open a bill
          (services/billing_payments.py) or stop orders (billing_debt.py).
Related:  app/services/billing_mail.py (an email that came back) ·
          app/services/billing_provider.py (the payment link).
History:  MEH-3180 (creation, 2026-12-29).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any, NamedTuple

from sqlalchemy.orm import Session

from app import pricing
from app.models.billing_payments import BillingPaymentRequest
from app.models.models import Producer
from app.sentry import capture_background_exception
from app.services import (
    billing_debt,
    billing_mail,
    billing_payments,
    billing_provider,
)
from app.services.business_owner import verified_owner
from app.services.email import send_email_result

logger = logging.getLogger(__name__)

KIND_BILL = "billing_bill"
KIND_REMINDER = "billing_bill_reminder"


class BillFacts(NamedTuple):
    business: str
    # What is asked for now.
    amount_agorot: int
    # The payment company's link, or None: then only a bank transfer.
    pay_url: str | None


Words = Callable[[BillFacts], tuple[str, str]]
# (subject, body). None = not approved yet, and no email of this kind leaves.
BILL_WORDS: Words | None = None
REMINDER_WORDS: Words | None = None


def _email_bill(db: Session, bill: Any, kind: str, words: Words, amount: int) -> bool:
    producer: Any = bill.producer_id and db.get(Producer, bill.producer_id)
    owner = verified_owner(db, bill.producer_id) if producer else None
    if owner is None or not billing_mail.bounces_are_reported():
        logger.error("[BILLING-BILLS] nobody to send a bill to, or no bounces")
        return False
    # The link is always the open bill's: a reminder may be about an older one,
    # which a newer bill replaced.
    asked = billing_payments.open_request(db, bill.producer_ref)
    link = billing_provider.link_for(db, asked) if asked else None
    facts = BillFacts(str(producer.name), amount, link)
    subject, body = words(facts)
    outcome = send_email_result(
        str(owner.email),
        subject,
        body,
        kind=kind,
        test_cause=bool(owner.is_test or producer.is_test),
    )
    if outcome != "sent":
        logger.error("[BILLING-BILLS] not sent: %s", outcome)
    return outcome == "sent"


def _locked(db: Session, bill_id: Any) -> Any:
    """The bill, while nobody else is sending it."""
    return (
        db.query(BillingPaymentRequest)
        .filter(BillingPaymentRequest.id == bill_id)
        .with_for_update(skip_locked=True)
        .populate_existing()
        .first()
    )


def _send_bill(db: Session, bill: Any) -> bool:
    if BILL_WORDS is None or bill.status != "open" or bill.sent_at is not None:
        return False
    if not billing_mail.may_send(bill):
        return False
    if not _email_bill(db, bill, KIND_BILL, BILL_WORDS, int(bill.amount_agorot)):
        return False
    billing_payments.mark_sent(db, bill)
    billing_mail.left(bill)
    return True


def _send_reminder(db: Session, bill: Any) -> bool:
    if REMINDER_WORDS is None or bill.reminded_on is not None:
        return False
    if not billing_mail.may_send(bill):
        return False
    owed = billing_debt.unpaid(db, bill)
    if not owed or not _email_bill(db, bill, KIND_REMINDER, REMINDER_WORDS, owed):
        return False
    billing_debt.mark_reminded(bill)
    billing_mail.left(bill, "reminder_email_id")
    return True


def _for_each_bill(
    db: Session, ids: list[Any], send: Callable[[Session, Any], bool]
) -> int:
    sent = 0
    for bill_id in ids:
        try:
            bill = _locked(db, bill_id)
            sent += bill is not None and send(db, bill)
            db.commit()
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="billing_bills")
    return sent


def send_bills(db: Session) -> int:
    """Email every open bill that did not leave yet."""
    if not pricing.payments_are_open() or BILL_WORDS is None:
        return 0
    waiting = db.query(BillingPaymentRequest.id).filter(
        BillingPaymentRequest.status == "open",
        BillingPaymentRequest.sent_at.is_(None),
        BillingPaymentRequest.producer_id.isnot(None),
    )
    return _for_each_bill(db, [bill_id for (bill_id,) in waiting], _send_bill)


def send_reminders(db: Session) -> int:
    """One reminder for a debt whose last day to pay passed."""
    if not pricing.payments_are_open() or REMINDER_WORDS is None:
        return 0
    late = [bill.id for bill in billing_debt.reminders_due(db)]
    return _for_each_bill(db, late, _send_reminder)
