# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_accounts
Purpose:  What billing a business has to remember (MEH-3180 stage 2): the
          written notices it got, the track it chose, each month's statement,
          corrections to one, every change of its billing state, on whose
          name and to which address its receipts go, and which were issued.
Touches:  billing_notices, billing_tracks, billing_statements,
          billing_adjustments, billing_state_changes,
          billing_receipt_details, billing_receipts.
Does NOT: charge. The writers are services/billing_notice.py, billing_track.py,
          billing_month.py, billing_report.py and billing_receipt_details.py;
          billing_receipts has none before a provider is chosen (stage 5).
          Does NOT hold a card, a bank account, a payment token or the text
          of a message. The one email address is where receipts are sent.
Related:  app/models/billing.py (the ledger and the current state) ·
          app/services/billing_statement.py (computes a statement) · business terms §4.
History:  MEH-3180 (creation, 2026-12-23; receipt details, 24/12; receipts,
          25/12).

Kept after the business is deleted, like the ledger (MEH-3208): `producer_id`
goes NULL and `producer_ref` stays. These rows are the proof behind a charge,
and bookkeeping records are kept seven years.

A draft merge (services/draft_merge_policy.py) moves both ids to the page that
stays. The "once" rules are on `producer_id`; its NULL after a delete never
collides.
"""

from __future__ import annotations

import uuid

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.utils.clock import utc_now
from datetime import date
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

NOTICE_KINDS = ("start", "joiner_end", "price_change", "unpaid")
TRACKS = ("monthly", "yearly", "commission", "page_only")
TRACK_CHOSEN_BY = ("owner", "admin", "notice_ended")
STATEMENT_STATUSES = ("draft", "sent", "due", "paid", "unpaid", "nothing_due")
ADJUSTMENT_KINDS = ("dispute", "objection", "refund", "manual")
ADJUSTMENT_STATUSES = ("open", "accepted", "rejected")
RECEIPT_KINDS = ("receipt", "refund")


def _value_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({','.join(repr(v) for v in values)})"


def _producer_id() -> Mapped[uuid.UUID | None]:
    return mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("producers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )


def _producer_ref() -> Mapped[uuid.UUID]:
    """The same id, kept after the business is gone. Not a foreign key."""
    return mapped_column(
        UUID(as_uuid=True),
        nullable=False,
        default=lambda ctx: ctx.get_current_parameters()["producer_id"],
    )


def _statement_id() -> Mapped[uuid.UUID]:
    return mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("billing_statements.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )


def _email_id() -> Mapped[str | None]:
    """Resend's id of an email we sent, the join to email_events."""
    return mapped_column(sa.String(64), nullable=True)


def _bounces() -> Mapped[int]:
    """How many times this email came back: each time doubles the wait before
    the next try (services/billing_mail.py)."""
    return mapped_column(sa.Integer, nullable=False, default=0, server_default="0")


def _created_at() -> Mapped[datetime]:
    return mapped_column(
        sa.DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        server_default=sa.text("now()"),
    )


def _updated_at() -> Mapped[datetime]:
    return mapped_column(
        sa.DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=sa.text("now()"),
    )


class BillingNotice(Base):
    """One written notice business terms §4 requires before something changes. Without
    a row here nothing may be charged: `ends_on` is the last day of it."""

    __tablename__ = "billing_notices"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID | None] = _producer_id()
    producer_ref: Mapped[uuid.UUID] = _producer_ref()
    kind: Mapped[str] = mapped_column(sa.String(20), nullable=False)
    # What this notice is about, so the same one is never sent twice: "" for
    # `start` and `joiner_end`, the version for `price_change`, the month
    # («2027-03») for `unpaid`.
    about: Mapped[str] = mapped_column(
        sa.String(20), nullable=False, default="", server_default=""
    )
    # NULL = claimed by a job, not handed to the mail service yet.
    sent_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    ends_on: Mapped[date | None] = mapped_column(sa.Date, nullable=True)
    price_list_version: Mapped[int] = mapped_column(sa.Integer, nullable=False)
    # Resend's id of the email, to find what became of it in email_events.
    # NULL = sent before the column existed.
    resend_email_id: Mapped[str | None] = _email_id()
    # When Resend reported that the email did not arrive. The notice is then
    # taken back: `sent_at` and `ends_on` are NULL again (services/
    # billing_notice_reach.py), unless the owner approved its terms on the site.
    undelivered_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    bounces: Mapped[int] = _bounces()
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    __table_args__ = (
        sa.UniqueConstraint(
            "producer_id", "kind", "about", name="uq_billing_notices_once"
        ),
        sa.CheckConstraint(
            _value_in("kind", NOTICE_KINDS), name="ck_billing_notices_kind"
        ),
        sa.CheckConstraint(
            "(sent_at IS NULL) = (ends_on IS NULL)", name="ck_billing_notices_sent"
        ),
    )


class BillingTrack(Base):
    """The track a business is on from a day, and who agreed to it. A change
    closes the row (`ends_before`) and opens a new one, so the row is also the
    record of consent."""

    __tablename__ = "billing_tracks"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID | None] = _producer_id()
    producer_ref: Mapped[uuid.UUID] = _producer_ref()
    track: Mapped[str] = mapped_column(sa.String(12), nullable=False)
    starts_on: Mapped[date] = mapped_column(sa.Date, nullable=False)
    # The first day it no longer covers. NULL = still running.
    ends_before: Mapped[date | None] = mapped_column(sa.Date, nullable=True)
    # The price list shown when it was chosen.
    price_list_version: Mapped[int] = mapped_column(sa.Integer, nullable=False)
    chosen_by: Mapped[str] = mapped_column(sa.String(12), nullable=False)
    chosen_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utc_now
    )
    # The account that pressed the button; NULL for `notice_ended`, or once
    # that account is deleted.
    chosen_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    __table_args__ = (
        sa.CheckConstraint(_value_in("track", TRACKS), name="ck_billing_tracks_track"),
        sa.CheckConstraint(
            _value_in("chosen_by", TRACK_CHOSEN_BY), name="ck_billing_tracks_chosen_by"
        ),
        # Equal = cancelled before or on its first day.
        sa.CheckConstraint(
            "ends_before IS NULL OR ends_before >= starts_on",
            name="ck_billing_tracks_dates",
        ),
        # One running track per business.
        sa.Index(
            "uq_billing_tracks_one_open",
            "producer_id",
            unique=True,
            postgresql_where=sa.text("ends_before IS NULL"),
        ),
        sa.Index("ix_billing_tracks_ref_starts", "producer_ref", "starts_on"),
    )


class BillingStatement(Base):
    """One business, one Israel calendar month: what
    services/billing_statement.py computed. One row per month, however many
    times the job runs."""

    __tablename__ = "billing_statements"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID | None] = _producer_id()
    producer_ref: Mapped[uuid.UUID] = _producer_ref()
    # The 1st of the month.
    month: Mapped[date] = mapped_column(sa.Date, nullable=False)
    status: Mapped[str] = mapped_column(
        sa.String(12), nullable=False, default="draft", server_default="draft"
    )
    price_list_version: Mapped[int] = mapped_column(sa.Integer, nullable=False)
    bookings: Mapped[int] = mapped_column(sa.Integer, nullable=False)
    value_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    threshold_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    commission_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    subscription_fee_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    # The accepted corrections: negative lowers the total.
    adjustment_agorot: Mapped[int] = mapped_column(
        sa.BigInteger, nullable=False, default=0, server_default="0"
    )
    total_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    # One of the launch joiner's reduced months (counted, never stored twice).
    uses_joiner_month: Mapped[bool] = mapped_column(
        sa.Boolean, nullable=False, default=False, server_default="false"
    )
    sent_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    # The last day to report a booking that did not happen.
    dispute_until: Mapped[date | None] = mapped_column(sa.Date, nullable=True)
    # The summary's email, and when it came back: a summary that did not arrive
    # is a draft again, and its days to report start over.
    resend_email_id: Mapped[str | None] = _email_id()
    undelivered_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    bounces: Mapped[int] = _bounces()
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    __table_args__ = (
        sa.UniqueConstraint("producer_id", "month", name="uq_billing_statements_month"),
        sa.CheckConstraint(
            _value_in("status", STATEMENT_STATUSES), name="ck_billing_statements_status"
        ),
        sa.CheckConstraint(
            "EXTRACT(DAY FROM month) = 1", name="ck_billing_statements_first_day"
        ),
        sa.CheckConstraint(
            "bookings >= 0 AND value_agorot >= 0 AND threshold_agorot >= 0"
            " AND commission_agorot >= 0 AND subscription_fee_agorot >= 0"
            " AND total_agorot >= 0"
            " AND (status <> 'nothing_due' OR total_agorot = 0)",
            name="ck_billing_statements_amounts",
        ),
        sa.CheckConstraint(
            "total_agorot = commission_agorot + subscription_fee_agorot"
            " + adjustment_agorot",
            name="ck_billing_statements_total",
        ),
        # A business gets the summary, and its days to dispute, before a charge.
        sa.CheckConstraint(
            "(sent_at IS NULL) = (dispute_until IS NULL)"
            " AND (sent_at IS NOT NULL OR status IN ('draft','nothing_due'))",
            name="ck_billing_statements_sent",
        ),
    )


class BillingAdjustment(Base):
    """A correction to one statement, always with a reason: `dispute`, a booking
    the business says did not happen; `objection`, a written objection to the
    charge itself (business terms §4: not a debt until answered, and the answer starts
    a new 14 days); `refund`, money returned; `manual`, an admin's change."""

    __tablename__ = "billing_adjustments"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID | None] = _producer_id()
    producer_ref: Mapped[uuid.UUID] = _producer_ref()
    # RESTRICT: a statement someone corrected is never deleted.
    statement_id: Mapped[uuid.UUID] = _statement_id()
    kind: Mapped[str] = mapped_column(sa.String(10), nullable=False)
    status: Mapped[str] = mapped_column(
        sa.String(10), nullable=False, default="open", server_default="open"
    )
    billable_event_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("billable_events.id", ondelete="RESTRICT"),
        nullable=True,
    )
    # A `dispute` about money given back, not a booking that did not happen:
    # how much the business says it returned. NULL = the booking itself.
    refunded_agorot: Mapped[int | None] = mapped_column(sa.BigInteger, nullable=True)
    # Negative lowers what is owed. Once accepted it joins the statement's
    # `adjustment_agorot`, except a `refund`: that is money returned after a
    # payment, and a paid statement keeps the amount that was charged.
    amount_agorot: Mapped[int] = mapped_column(
        sa.BigInteger, nullable=False, default=0, server_default="0"
    )
    # The business's words (dispute, objection) or the admin's.
    reason: Mapped[str] = mapped_column(sa.Text, nullable=False)
    answer: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    answered_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    __table_args__ = (
        sa.CheckConstraint(
            _value_in("kind", ADJUSTMENT_KINDS), name="ck_billing_adjustments_kind"
        ),
        sa.CheckConstraint(
            _value_in("status", ADJUSTMENT_STATUSES),
            name="ck_billing_adjustments_status",
        ),
        sa.CheckConstraint(
            "(status = 'open') = (answered_at IS NULL)",
            name="ck_billing_adjustments_answered",
        ),
        # Only an admin's change can raise the charge; a dispute names its booking.
        sa.CheckConstraint(
            "(kind = 'manual' OR amount_agorot <= 0)"
            " AND (kind <> 'dispute' OR billable_event_id IS NOT NULL)",
            name="ck_billing_adjustments_dispute",
        ),
        sa.CheckConstraint(
            "char_length(reason) BETWEEN 1 AND 1000"
            " AND (answer IS NULL OR char_length(answer) BETWEEN 1 AND 1000)",
            name="ck_billing_adjustments_text",
        ),
        sa.CheckConstraint(
            "refunded_agorot IS NULL OR (refunded_agorot > 0 AND kind = 'dispute')",
            name="ck_billing_adjustments_refunded",
        ),
        # A booking is taken off once. A report that was refused leaves room for
        # another one, about something else (services/billing_report.py).
        sa.Index(
            "uq_billing_adjustments_event_kind_live",
            "billable_event_id",
            "kind",
            unique=True,
            postgresql_where=sa.text("status <> 'rejected'"),
        ),
        # Every row of a booking, also the refused ones.
        sa.Index("ix_billing_adjustments_event", "billable_event_id"),
    )


class BillingStateChange(Base):
    """History of `business_billing.state`. Rows are only added."""

    __tablename__ = "billing_state_changes"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID | None] = _producer_id()
    producer_ref: Mapped[uuid.UUID] = _producer_ref()
    from_state: Mapped[str] = mapped_column(sa.String(12), nullable=False)
    to_state: Mapped[str] = mapped_column(sa.String(12), nullable=False)
    # A short code for why («notice_sent», «paid»), never free text.
    reason: Mapped[str] = mapped_column(sa.String(40), nullable=False)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    __table_args__ = (
        sa.CheckConstraint(
            "from_state IN ('launch','notice','active','page_only','unpaid')"
            " AND to_state IN ('launch','notice','active','page_only','unpaid')"
            " AND from_state <> to_state",
            name="ck_billing_state_changes_states",
        ),
        sa.Index("ix_billing_state_changes_ref_created", "producer_ref", "created_at"),
    )


class BillingLastLetter(Base):
    """Where the last summary of a deleted page is sent, for as long as it may
    have to be sent again (services/billing_closing.py). The one place an
    address outlives its page before a receipt exists, so the row goes as soon
    as nothing more can be sent."""

    __tablename__ = "billing_last_letters"

    statement_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("billing_statements.id", ondelete="CASCADE"),
        primary_key=True,
    )
    email: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    # The deleted page's name: the email opens with it.
    business: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()


class BillingReceiptDetails(Base):
    """On whose name a business's receipts are issued, where they are emailed,
    and its dated consent to get them that way. A change closes the row
    (`replaced_at`) and opens a new one, so an older consent stays readable."""

    __tablename__ = "billing_receipt_details"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID | None] = _producer_id()
    producer_ref: Mapped[uuid.UUID] = _producer_ref()
    # As registered with the tax authority; not the name on the page.
    payer_name: Mapped[str] = mapped_column(sa.String(200), nullable=False)
    email: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    # Which wording was ticked: app/pricing.py RECEIPT_CONSENT_VERSION.
    consent_version: Mapped[str] = mapped_column(sa.String(20), nullable=False)
    consented_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False
    )
    # NULL once that account is deleted.
    consented_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # NULL = in force.
    replaced_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    __table_args__ = (
        sa.CheckConstraint(
            "replaced_at IS NULL OR replaced_at >= consented_at",
            name="ck_billing_receipt_details_dates",
        ),
        sa.Index("ix_billing_receipt_details_producer_ref", "producer_ref"),
        sa.Index(
            "uq_billing_receipt_details_one_open",
            "producer_id",
            unique=True,
            postgresql_where=sa.text("replaced_at IS NULL"),
        ),
    )


class BillingReceipt(Base):
    """One document the receipts provider issued to a business: a receipt on
    a payment, or the document on money returned. The document itself stays
    with the provider; this row says which it is and where it opens."""

    __tablename__ = "billing_receipts"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID | None] = _producer_id()
    producer_ref: Mapped[uuid.UUID] = _producer_ref()
    # NULL = not about one month, such as a yearly subscription.
    statement_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey("billing_statements.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    kind: Mapped[str] = mapped_column(sa.String(10), nullable=False)
    # The running number printed on the document.
    number: Mapped[str] = mapped_column(sa.String(40), nullable=False)
    issued_on: Mapped[date] = mapped_column(sa.Date, nullable=False)
    # Always above 0; `kind` says which way the money went.
    amount_agorot: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    provider: Mapped[str] = mapped_column(sa.String(30), nullable=False)
    provider_document_id: Mapped[str] = mapped_column(sa.String(100), nullable=False)
    document_url: Mapped[str] = mapped_column(sa.String(1000), nullable=False)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _updated_at()

    __table_args__ = (
        # A provider's message that arrives twice never adds a second row.
        sa.UniqueConstraint(
            "provider", "provider_document_id", name="uq_billing_receipts_document"
        ),
        sa.CheckConstraint(
            _value_in("kind", RECEIPT_KINDS), name="ck_billing_receipts_kind"
        ),
        sa.CheckConstraint("amount_agorot > 0", name="ck_billing_receipts_amount"),
        # The owner's browser opens it.
        sa.CheckConstraint(
            "document_url LIKE 'https://%'", name="ck_billing_receipts_url"
        ),
        sa.Index("ix_billing_receipts_ref_issued", "producer_ref", "issued_on"),
    )
