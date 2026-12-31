"""
Module:   email_events (models)
Purpose:  One delivery event Resend reported for an email we sent (delivered,
          bounced, marked as spam, suppressed, clicked), so we can see which
          emails reach people and which ones they act on, per kind of email.
          MEH-3404: and EmailLog, one row per email handed to Resend, which
          the admin screen joins to those events by Resend's email id.
Touches:  DB tables email_events, email_log.
Does NOT: hold the address or the words of the email — only the recipient's
          domain and, when the address belongs to an account, its user id.
          Does NOT suppress anything: Resend keeps its own suppression list
          and skips a hard-bounced or complained address itself (it reports
          that as `email.suppressed`, which lands here too).
Related:  app/routers/resend_webhook.py (the only writer of email_events),
          app/services/email_log.py (the only writer of email_log),
          app/services/email.py `send_email(kind=…)` (the tag read back here),
          app/services/retention_purge.py (30-day purge, as the privacy page says),
          backend/alembic/versions/20261125_0100_e1a3c5b7d9f2_meh3839_email_events.py
History:  MEH-3839 (creation), MEH-3404 (EmailLog)
"""

import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from typing import Literal
from sqlalchemy.orm import Mapped, mapped_column

# The Resend event types we keep. Anything else Resend sends (email.sent,
# email.opened, contact.*, domain.*) is acknowledged and dropped: opens are
# not a reliable signal (Apple Mail loads every image on delivery).
EMAIL_EVENT_TYPES = (
    "email.delivered",
    "email.delivery_delayed",
    "email.bounced",
    "email.complained",
    "email.suppressed",
    "email.failed",
    "email.clicked",
)


class EmailEvent(UpdatedAt, Base):
    __tablename__ = "email_events"
    __table_args__ = (
        Index("ix_email_events_kind_created_at", "kind", "created_at"),
        Index("ix_email_events_user_id", "user_id"),
        Index("ix_email_events_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # Svix delivery id: Resend retries a delivery with the same id, so the
    # unique constraint is what makes a retry a no-op.
    svix_id: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    # The `kind` tag send_email put on the email ("order_new_order", ...), or
    # "other" for an untagged one.
    kind: Mapped[str] = mapped_column(String(40), nullable=False, default="other")
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    recipient_domain: Mapped[str | None] = mapped_column(String(255), nullable=True)
    resend_email_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Bounce "type/subType" or the suppression type — short, no text
    # from the receiving server (it can quote the address).
    detail: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )


# `outcome`: what happened when we handed the email to Resend. `redirected` =
# outside production, sent to ADMIN_EMAIL instead of the recipient (MEH-3402).
class EmailLog(Base):
    """MEH-3404: one row per email we sent or failed to send, 30 days.

    No address, subject or words: the recipient is a domain, an account id and
    a keyed fingerprint of the address (`services/email_log.address_hash`), so
    the admin can look an address up without the table listing addresses. The
    privacy page says the address and content are kept only until the email is
    sent. Whether it arrived is read from email_events, never copied here.
    """

    __tablename__ = "email_log"
    __table_args__ = (
        CheckConstraint(
            "outcome IN ('sent', 'redirected', 'failed')", name="ck_email_log_outcome"
        ),
        Index("ix_email_log_created_at_id", "created_at", "id"),
        Index("ix_email_log_user_id", "user_id"),
        Index("ix_email_log_recipient_hash", "recipient_hash"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    outcome: Mapped[Literal["sent", "redirected", "failed"]] = mapped_column(
        String(12), nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # The business that account ran when the email went out. Compared only, so no
    # foreign key: an email with a customer's details is not sent again to an
    # account that has moved to another business.
    producer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    recipient_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    recipient_domain: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Resend's id for the email: the join to email_events, and what «שליחה
    # חוזרת» reads the email back by. None when the send failed.
    resend_email_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # The exception's class name on a failed send, never its message (Resend
    # can quote the address in it).
    error: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # When the admin last sent this email again.
    resent_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now, onupdate=utc_now
    )
