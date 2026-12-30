# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_mail
Purpose:  Did a billing email arrive (MEH-3180)? One owner for the three that
          start days running: the written notice, the monthly summary and the
          bill. One that came back is taken back, as if it was never sent, and
          goes again after a wait.
Touches:  email_events (read); billing_statements and billing_payment_requests:
          sent_at, their last day, undelivered_at, bounces. Notices are taken
          back in services/billing_notice_reach.py, by the same reports.
Does NOT: send anything. The senders (billing_notice.py, billing_month.py,
          billing_bills.py) ask may_send() first and call left() after.
Related:  app/routers/resend_webhook.py (runs it when a notice's report comes) ·
          app/models/email_events.py (what Resend reported, kept 30 days).
History:  MEH-3180 (creation, 2026-12-29).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.models.billing_payments import BillingPaymentRequest
from app.models.email_events import EmailEvent
from app.models.utc_datetime import as_utc
from app.services.email import last_email_id
from app.utils.clock import israel_today, utc_now

# A complaint is not here: the email arrived and was marked as spam.
DID_NOT_ARRIVE = ("email.bounced", "email.suppressed", "email.failed")
# The wait after an email came back the first time; each time more doubles it.
# By then the owner may have a working address, and a dead one is not written
# to every week for years.
RETRY_AFTER = timedelta(days=7)
MOST_DOUBLINGS = 5


def bounces_are_reported() -> bool:
    """Without the webhook's secret Resend's reports are refused, and an email
    that came back would look like one that arrived. Then nothing that starts
    days running may leave."""
    return bool(settings.resend_webhook_secret)


def may_send(row: Any, now: datetime | None = None) -> bool:
    """False while a row whose email came back still waits for its next try."""
    if row.undelivered_at is None:
        return True
    doublings = min(max(row.bounces - 1, 0), MOST_DOUBLINGS)
    wait = RETRY_AFTER * 2**doublings
    return bool(as_utc(now or utc_now()) >= as_utc(row.undelivered_at) + wait)


def left(row: Any, column: str = "resend_email_id") -> None:
    """The row's email was taken by the mail service just now, in this thread.
    A report about an earlier email of this row is no longer about it."""
    setattr(row, column, last_email_id())
    row.undelivered_at = None


def came_back(db: Session, model: Any, column: str = "resend_email_id") -> list[Any]:
    """[(row, when)] of every email Resend reported as not arrived, and nobody
    took back yet. The rows are locked."""
    reported = (
        select(func.min(EmailEvent.created_at))
        .where(
            EmailEvent.resend_email_id == getattr(model, column),
            EmailEvent.event_type.in_(DID_NOT_ARRIVE),
        )
        .correlate(model)
        .scalar_subquery()
    )
    found: Any = (
        db.query(model, reported)
        .filter(model.undelivered_at.is_(None), reported.isnot(None))
        .with_for_update(of=model)
        .populate_existing()
        .all()
    )
    return list(found)


def _summary_was_read(db: Session, statement: Any) -> bool:
    """The business answered it, so it saw it, wherever the email went."""
    reports = db.query(BillingAdjustment.id).filter(
        BillingAdjustment.statement_id == statement.id,
        BillingAdjustment.kind.in_(("dispute", "objection")),
    )
    return reports.first() is not None


def take_back_undelivered(db: Session) -> int:
    """Take back every summary and bill whose email did not arrive. Runs when
    a notice's report comes in and daily, before months are closed. The caller
    commits; safe to run twice."""
    taken = 0
    for statement, reported in came_back(db, BillingStatement):
        taken += 1
        statement.undelivered_at = reported
        statement.bounces += 1
        closed = statement.status != "sent" or statement.dispute_until < israel_today()
        if closed or _summary_was_read(db, statement):
            continue  # flagged for the admin; what was acted on is not reopened
        statement.status = "draft"
        statement.sent_at = None
        statement.dispute_until = None
    for bill, reported in came_back(db, BillingPaymentRequest):
        taken += 1
        bill.undelivered_at = reported
        bill.bounces += 1
        bill.reminded_on = None
        bill.reminder_email_id = None  # it was about the bill that did not arrive
        bill.sent_at = None
        bill.due_on = None
    # The next question reads these rows again, and must see what was written.
    db.flush()
    for bill, reported in came_back(db, BillingPaymentRequest, "reminder_email_id"):
        taken += 1
        bill.undelivered_at = reported
        bill.bounces += 1
        bill.reminder_email_id = None
        bill.reminded_on = None
    db.flush()
    return taken


def businesses_not_reached(db: Session) -> set[Any]:
    """The businesses whose newest summary or bill came back."""
    missed: set[Any] = set()
    for model in (BillingStatement, BillingPaymentRequest):
        newest: dict[Any, Any] = {}
        for producer_id, undelivered_at in (
            db.query(model.producer_id, model.undelivered_at)
            .filter(model.producer_id.isnot(None))
            .order_by(model.created_at)
        ):
            newest[producer_id] = undelivered_at
        missed |= {producer_id for producer_id, at in newest.items() if at}
    return missed
