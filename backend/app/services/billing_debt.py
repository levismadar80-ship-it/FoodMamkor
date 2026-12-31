# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_debt
Purpose:  Which businesses owe for too long (MEH-3180): whose bill needs a
          reminder and whose new paid orders stop. Everything is read from the bills and the account each time;
          nobody is marked by hand, so a payment opens the orders at once.
Touches:  reads billing_payment_requests, billing_account_entries and the
          objections in billing_adjustments; writes `reminded_on`. The caller
          commits.
Does NOT: send a reminder (its words wait for Sapir), or stop anything while
          pricing.DEBT_STOPS_ORDERS is False. Does NOT know about the other
          reason to stop, payment terms not approved (billing_track.py): each
          reason opens on its own.
Related:  app/services/capabilities.py (asks debt_stopped) ·
          app/services/billing_objection.py (holds both) · business terms §4 «unpaid».
History:  MEH-3180 (creation, 2026-12-29).
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import Date, String, and_, cast, exists, func, or_, select, tuple_
from sqlalchemy.orm import Session, aliased

from app import pricing
from app.constants import UNPAID_SETTLE_DAYS
from app.models.billing_accounts import BillingAdjustment
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.config import BUSINESS_HOURS_TIMEZONE
from app.utils.clock import israel_today


def asks_for(request: Any, statement_id: Any) -> Any:
    """SQL: the bill asks for this statement too. A bill is for everything the
    account was charged until it was opened, not only for its newest month."""
    charge = aliased(BillingAccountEntry)
    return (
        select(charge.id)
        .where(
            charge.kind == "charge",
            charge.source == cast(statement_id, String),
            charge.producer_ref == request.producer_ref,
            charge.created_at <= request.created_at,
        )
        .correlate(BillingPaymentRequest)
        .exists()
    )


def _paid_in() -> Any:
    """SQL: what was paid and credited to the bill's account, 0 or less."""
    entry = aliased(BillingAccountEntry)
    return (
        select(func.coalesce(func.sum(entry.amount_agorot), 0))
        .where(
            entry.producer_ref == BillingPaymentRequest.producer_ref,
            entry.kind != "charge",
        )
        .correlate(BillingPaymentRequest)
        .scalar_subquery()
    )


def _objected(which: Any) -> Any:
    """SQL: how much of the months this bill asks for is held by an objection
    (`which` = the objections that hold). Only what is still unpaid of such a
    month: payments and credits cover the oldest charges first, and a month
    they covered holds nothing of the others."""
    charge, before = aliased(BillingAccountEntry), aliased(BillingAccountEntry)
    through = (
        select(func.sum(before.amount_agorot))
        .where(
            before.kind == "charge",
            before.producer_ref == charge.producer_ref,
            tuple_(before.created_at, before.id)
            <= tuple_(charge.created_at, charge.id),
        )
        .correlate(charge)
        .scalar_subquery()
    )
    left = func.least(charge.amount_agorot, func.greatest(through + _paid_in(), 0))
    return (
        select(func.coalesce(func.sum(left), 0))
        .select_from(BillingAdjustment)
        .join(charge, charge.source == cast(BillingAdjustment.statement_id, String))
        .where(
            BillingAdjustment.kind == "objection",
            which,
            charge.kind == "charge",
            charge.producer_ref == BillingPaymentRequest.producer_ref,
            charge.created_at <= BillingPaymentRequest.created_at,
        )
        .correlate(BillingPaymentRequest)
        .scalar_subquery()
    )


def _unpaid_part(held: Any = None) -> Any:
    """SQL: how much of the charges up to a bill is still not covered, without
    the months an objection holds. A month with an open objection is not a debt
    until it is answered (§4 «unpaid»)."""
    if held is None:
        held = BillingAdjustment.status == "open"
    return BillingPaymentRequest.charged_through_agorot + _paid_in() - _objected(held)


def _answered_since(day: Any) -> Any:
    """SQL: objections still open, or answered on `day` or later."""
    answered_on = cast(
        func.timezone(BUSINESS_HOURS_TIMEZONE, BillingAdjustment.answered_at), Date
    )
    return or_(BillingAdjustment.status == "open", answered_on >= day)


def debt_stopped() -> Any:
    """The ids of the businesses whose new paid orders stop for a debt, as a
    subquery: a bill was sent, its reminder too, UNPAID_SETTLE_DAYS passed, and
    enough of it is still unpaid. A month the business objected to is counted
    only UNPAID_SETTLE_DAYS after our answer; the other months do not wait."""
    last_day = israel_today() - timedelta(days=UNPAID_SETTLE_DAYS)
    return select(BillingPaymentRequest.producer_id).where(
        BillingPaymentRequest.reminded_on < last_day,
        _unpaid_part(_answered_since(last_day)) >= pricing.DEBT_STOPS_FROM_AGOROT,
    )


def reminders_due(db: Session) -> list[Any]:
    """The bills whose last day passed with no reminder yet, the oldest of each
    business. services/billing_bills.py sends them, once Sapir
    approves the text."""
    told = aliased(BillingPaymentRequest)
    told_on = cast(func.timezone(BUSINESS_HOURS_TIMEZONE, told.sent_at), Date)
    late = (
        db.query(BillingPaymentRequest)
        .filter(
            BillingPaymentRequest.due_on < israel_today(),
            BillingPaymentRequest.reminded_on.is_(None),
            # A part payment replaces the bill, not the debt. Whoever was
            # reminded about the same charges is not reminded about them again,
            # and nobody is reminded on the day a bill of any month was sent.
            ~exists().where(
                told.producer_ref == BillingPaymentRequest.producer_ref,
                or_(
                    and_(
                        told.reminded_on.isnot(None),
                        told.charged_through_agorot
                        == BillingPaymentRequest.charged_through_agorot,
                    ),
                    told_on >= israel_today(),
                ),
            ),
            # A deleted page has no address to write to.
            BillingPaymentRequest.producer_id.isnot(None),
            _unpaid_part() >= pricing.DEBT_STOPS_FROM_AGOROT,
        )
        .order_by(BillingPaymentRequest.due_on, BillingPaymentRequest.created_at)
    )
    first: dict[Any, Any] = {}
    for request in late:
        first.setdefault(request.producer_ref, request)
    return list(first.values())


def forget_covered(db: Session, producer_ref: Any) -> None:
    """Called before a payment is taken back. What the payments had covered was
    not a debt, so the days and the reminder of its bills are over. Once it is
    owed again the business is told again and gets all its days (§4 «unpaid»);
    with the old reminder its orders would stop the same minute."""
    covered: Any = (
        db.query(BillingPaymentRequest)
        .filter(
            BillingPaymentRequest.producer_ref == producer_ref,
            BillingPaymentRequest.charged_through_agorot + _paid_in()
            < pricing.DEBT_STOPS_FROM_AGOROT,
        )
        .populate_existing()
    )
    for request in covered:  # as services/billing_mail.py does for one that came back
        request.sent_at = None
        request.due_on = None
        request.reminded_on = None
        request.reminder_email_id = None  # its report is about days that ended
    db.flush()


def unpaid(db: Session, request: Any) -> int:
    """How much of what this bill asked for is still owed today."""
    found = db.query(_unpaid_part()).filter(BillingPaymentRequest.id == request.id)
    return max(int(found.scalar() or 0), 0)


def mark_reminded(request: Any) -> None:
    """The reminder left. The last days to pay run from today."""
    if request.reminded_on is None:
        request.reminded_on = israel_today()
