# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_payments
Purpose:  The money between Mehamakor and one business (MEH-3180): every
          charge, payment and credit, one row each, and the bills it is asked
          to pay.
Touches:  billing_account_entries, billing_payment_requests.
Does NOT: charge a card or hold payment details. `way` is a word («bit»,
          «transfer»), never an account or a card number. The writers are
          services/billing_account.py (entries) and
          services/billing_payments.py (requests).
Related:  app/models/billing_accounts.py (the monthly statement a charge
          comes from) · app/pricing.py (the switches and the days).
History:  MEH-3180 (creation, 2026-12-29).

Kept after the business is deleted, like the rest of the billing records:
`producer_id` goes NULL and `producer_ref` stays.
"""

from __future__ import annotations

import uuid

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.billing_accounts import (
    _bounces,  # noqa: PLC2701 — the same columns on every billing table
    _created_at,
    _email_id,
    _producer_id,
    _producer_ref,
    _statement_id,
    _updated_at,
    _value_in,
)
from datetime import date
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

# charge: a statement that closed. payment: money that arrived. credit: money
# taken off after the charge. reversal: a payment written by mistake.
ENTRY_KINDS = ("charge", "payment", "credit", "reversal")
REQUEST_STATUSES = ("open", "paid", "cancelled")


class BillingAccountEntry(Base):
    """One movement in a business's running account. Rows are only added; what
    the business owes is the sum of `amount_agorot`."""

    __tablename__ = "billing_account_entries"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id = _producer_id()
    producer_ref = _producer_ref()
    kind: Mapped[str] = mapped_column(sa.String(10), nullable=False)
    # What the row is about, unique per kind, so nothing is written twice: the
    # statement of a charge, the correction behind a credit, the payment's own
    # reference, the payment a reversal takes back.
    source: Mapped[str] = mapped_column(sa.String(120), nullable=False)
    # Positive = the business owes more; negative = it owes less.
    amount_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    # The Israel day it happened: the close, the day the money arrived.
    happened_on: Mapped[date] = mapped_column(sa.Date, nullable=False)
    # The bill a payment was made for; NULL when it named none.
    request_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("billing_payment_requests.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    # How it was paid. NULL on every kind but a payment.
    way: Mapped[str | None] = mapped_column(sa.String(20), nullable=True)
    created_at = _created_at()
    updated_at = _updated_at()

    __table_args__ = (
        sa.UniqueConstraint("kind", "source", name="uq_billing_account_entries_source"),
        sa.CheckConstraint(
            _value_in("kind", ENTRY_KINDS), name="ck_billing_account_entries_kind"
        ),
        sa.CheckConstraint(
            "CASE WHEN kind IN ('charge','reversal') THEN amount_agorot > 0"
            " ELSE amount_agorot < 0 END",
            name="ck_billing_account_entries_amount",
        ),
        sa.CheckConstraint(
            "(kind = 'payment') = (way IS NOT NULL)",
            name="ck_billing_account_entries_way",
        ),
        sa.Index("ix_billing_account_entries_ref", "producer_ref"),
    )


class BillingPaymentRequest(Base):
    """One bill: what a business is asked to pay, all of it together, for the
    newest statement and whatever was left from before. One is open at a time."""

    __tablename__ = "billing_payment_requests"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id = _producer_id()
    producer_ref = _producer_ref()
    statement_id = _statement_id()
    status: Mapped[str] = mapped_column(
        sa.String(10), nullable=False, default="open", server_default="open"
    )
    # Never changed: another amount is another bill.
    amount_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    # Every charge of the account up to this bill, paid or not. What was paid
    # and credited settles the oldest charges first, so a bill is settled once
    # they reach this sum (services/billing_payments.py).
    charged_through_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    # NULL = the business did not get it yet, so no day runs.
    sent_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    # The last day to pay: pricing.BILL_DUE_DAYS after it was sent.
    due_on: Mapped[date | None] = mapped_column(sa.Date, nullable=True)
    reminded_on: Mapped[date | None] = mapped_column(sa.Date, nullable=True)
    # The emails of the bill and of its reminder, and when the last of them
    # came back: a bill that did not arrive was not sent, and no day runs.
    resend_email_id = _email_id()
    reminder_email_id = _email_id()
    undelivered_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    bounces = _bounces()
    # The payment company's link for this bill, and its id there. All NULL
    # until one is chosen (services/billing_provider.py).
    provider: Mapped[str | None] = mapped_column(sa.String(20), nullable=True)
    provider_ref: Mapped[str | None] = mapped_column(sa.String(120), nullable=True)
    pay_url: Mapped[str | None] = mapped_column(sa.String(500), nullable=True)
    created_at = _created_at()
    updated_at = _updated_at()

    __table_args__ = (
        sa.CheckConstraint(
            _value_in("status", REQUEST_STATUSES),
            name="ck_billing_payment_requests_status",
        ),
        sa.CheckConstraint(
            "amount_agorot > 0 AND charged_through_agorot >= amount_agorot",
            name="ck_billing_payment_requests_amounts",
        ),
        # A reminder is only for a bill that was sent and whose day passed.
        sa.CheckConstraint(
            "(sent_at IS NULL) = (due_on IS NULL)"
            " AND (reminded_on IS NULL OR reminded_on > due_on)",
            name="ck_billing_payment_requests_days",
        ),
        sa.Index(
            "uq_billing_payment_requests_one_open",
            "producer_ref",
            unique=True,
            postgresql_where=sa.text("status = 'open'"),
        ),
    )
