"""
Module:   email_outbox (model)
Purpose:  One email the site owes someone, written in the same transaction as
          the thing that caused it (a business approved, a sign-up taken), so
          a deploy, a crash or a Resend hiccup between the commit and the send
          no longer loses it.
Touches:  DB table email_outbox.
Does NOT: send anything — app/services/email_outbox.py does. Does NOT hold an
          order's messages: those live in product_order_notifications
          (app/models/product_orders.py), composed at send time.
Related:  app/services/email_outbox.py (enqueue_email, dispatch_due),
          app/worker.py (the loop that runs the dispatcher),
          backend/alembic/versions/20261120_2300_c5e7a9b1d3f6_meh3535_email_outbox.py
History:  MEH-3535 (creation)
"""

import uuid

from sqlalchemy import (
    CheckConstraint,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UpdatedAt, UtcDateTime, check_in
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

# DO NOT edit these without the matching literals in the MEH-3535 revision —
# tests/test_meh3535_email_outbox.py compares the two.
EMAIL_OUTBOX_OUTCOMES = ("pending", "sent", "failed", "skipped")


class EmailOutbox(UpdatedAt, Base):
    """A row is the promise; the dispatcher keeps it.

    The address and the content are stored because, unlike an order's
    messages, these emails are rendered from the moment they describe (the
    approval, the sign-up) and cannot be rebuilt later. They are cleared the
    moment the row is finished (sent, skipped or failed), and the bare row is
    deleted by the retention purge after 30 days.
    """

    __tablename__ = "email_outbox"
    __table_args__ = (
        CheckConstraint(
            check_in("outcome", EMAIL_OUTBOX_OUTCOMES),
            name="email_outbox_outcome_check",
        ),
        Index(
            "ix_email_outbox_due",
            "send_after",
            postgresql_where=text("outcome = 'pending'"),
        ),
        Index("ix_email_outbox_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # What the email is, as a short code ("producer_approved", ...): the only
    # thing an admin needs to read a row once its content is cleared.
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    to_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    # Text, not a bounded string: a subject wraps a title of up to 300
    # characters, and an overflow would fail the sign-up that queued it.
    subject: Mapped[str | None] = mapped_column(Text, nullable=True)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    html: Mapped[str | None] = mapped_column(Text, nullable=True)
    reply_to: Mapped[str | None] = mapped_column(String(320), nullable=True)
    # MEH-4467: what the email is about («registration:<id>»), so that a late
    # one is checked before it goes out (services/email_still_true.py). No
    # foreign key: the cause may be deleted first. NULL = nothing to check.
    about: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # Named `outcome`, like product_order_notifications: a row is not a
    # status machine anyone else moves.
    outcome: Mapped[str] = mapped_column(
        String(10), default="pending", nullable=False, server_default=text("'pending'")
    )
    send_after: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )
    attempts: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False, server_default=text("0")
    )
    # A short code, never a message body or an address.
    last_error: Mapped[str | None] = mapped_column(String(20), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
