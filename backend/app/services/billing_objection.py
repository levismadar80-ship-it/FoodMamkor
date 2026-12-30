# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_objection
Purpose:  A business's written objection to a bill, and our written answer
          (MEH-3180, business terms §4 «unpaid»). While it is open the bill is
          not a debt; the answer gives the days to pay again.
Touches:  billing_adjustments (kind `objection`), billing_statements and,
          through services/billing_account.py, the running account. The caller
          commits.
Does NOT: take the report of one booking before the bill
          (services/billing_report.py), or send the answer: there is no screen
          for it yet, and a business writes to the address in the terms.
Related:  app/services/billing_debt.py (reads it).
History:  MEH-3180 (creation, 2026-12-29).
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import literal
from sqlalchemy.orm import Session

from app.constants import UNPAID_SETTLE_DAYS
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.models.billing_payments import BillingPaymentRequest
from app.models.models import Producer
from app.models.utc_datetime import as_utc
from app.services import (
    billing_account,
    billing_ledger,
    billing_month,
    billing_payments,
)
from app.services.billing_debt import asks_for
from app.utils.clock import israel_today, utc_now


class ObjectionRefused(Exception):
    """This bill cannot be objected to; `code` says why."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _is_in(statement: Any, booking: Any) -> bool:
    """One of the bookings this month counted."""
    month = billing_month.month_of(statement)
    return bool(
        booking.status == "counted"
        and booking.producer_ref == statement.producer_ref
        and month.start() <= as_utc(booking.occurred_at) < month.next().start()
    )


def object_to_bill(
    db: Session, statement: Any, reason: str, *, booking: Any = None
) -> Any:
    """A written objection to a bill (§4 «unpaid»): not a debt until it is
    answered. Once per statement, and before the days to pay are over. Any
    month the bill asks for, not only its newest. `booking` = the objection is
    about that one ledger row."""
    billing_account.lock_billing(db, statement.producer_ref)
    requests: Any = db.query(BillingPaymentRequest).filter(
        asks_for(BillingPaymentRequest, literal(statement.id))
    )
    if statement.status != "due" or requests.first() is None:
        raise ObjectionRefused("billing_objection_no_bill")
    if booking is not None and not _is_in(statement, booking):
        raise ObjectionRefused("billing_objection_booking")
    if (
        db.query(BillingAdjustment.id)
        .filter_by(statement_id=statement.id, kind="objection")
        .first()
        is not None
    ):
        raise ObjectionRefused("billing_objection_once")
    last_day = israel_today() - timedelta(days=UNPAID_SETTLE_DAYS)
    if requests.filter(BillingPaymentRequest.reminded_on < last_day).first():
        raise ObjectionRefused("billing_objection_late")
    row = BillingAdjustment(
        producer_id=statement.producer_id,
        producer_ref=statement.producer_ref,
        statement_id=statement.id,
        kind="objection",
        billable_event_id=booking.id if booking else None,
        reason=reason,
    )
    db.add(row)
    db.flush()
    return row


def answer_objection(  # noqa: PLR0913 — one keyword per way to answer
    db: Session,
    objection: Any,
    *,
    answer: str,
    booking: Any = None,
    lower_by: int = 0,
    about_no_booking: bool = False,
) -> None:
    """Answer in writing. With neither a booking nor a sum the charge stands,
    and the business has the days to pay again.

    `booking` = this ledger row did not take place: it is taken off, and the
    month goes down by what it paid. The answer keeps which one it was, so a
    later cancellation of the same booking gives nothing back again.
    `lower_by` = another reason to lower. It is refused without
    `about_no_booking`, said by whoever answers: a booking lowered as a mere
    sum would be credited a second time once it is cancelled."""
    billing_account.lock_billing(db, objection.producer_ref)  # first, as everywhere
    statement: Any = (
        db.query(BillingStatement)
        .filter(BillingStatement.id == objection.statement_id)
        .with_for_update()
        .populate_existing()
        .one()
    )
    db.refresh(objection)
    left = statement.total_agorot - billing_account.given_back(db, statement)
    if objection.status != "open" or not 0 <= lower_by <= left:
        raise ObjectionRefused("billing_objection_answer")
    named = booking is not None or objection.billable_event_id is not None
    if lower_by and (named or not about_no_booking):
        raise ObjectionRefused("billing_objection_say_which_booking")
    if booking is not None:
        lower_by = _void_in_month(db, statement, booking, left)
        objection.billable_event_id = booking.id
    accepted = bool(lower_by) or booking is not None
    objection.status = "accepted" if accepted else "rejected"
    objection.amount_agorot = -lower_by
    objection.answer = answer
    objection.answered_at = utc_now()
    statement.adjustment_agorot -= lower_by
    billing_month.refresh_total(db, statement)
    if statement.total_agorot == 0:
        statement.status = "nothing_due"
    billing_account.credit(db, objection)
    billing_payments.refresh_request(db, statement.producer_ref)


def _void_in_month(db: Session, statement: Any, booking: Any, left: int) -> int:
    """Void the booking, and say how much its month goes down by."""
    producer: Any = statement.producer_id and db.get(Producer, statement.producer_id)
    if producer is None or not _is_in(statement, booking):
        raise ObjectionRefused("billing_objection_booking")
    month = billing_month.month_of(statement)
    before = billing_month.compute(db, producer, month).commission_agorot
    billing_ledger.void_reported(db, booking)
    after = billing_month.compute(db, producer, month).commission_agorot
    return max(0, min(before - after, left))
