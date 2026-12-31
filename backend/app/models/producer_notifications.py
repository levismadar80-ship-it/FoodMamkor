"""
Module:   producer_notifications
Purpose:  The producers columns that decide which emails and reminders a
          business gets, kept out of models.py (at its 1,500-line cap).
          Mixed into Producer, so they are ordinary producers columns.
Touches:  table producers (columns only; no table of its own).
Does NOT: decide anything (services/owner_email_prefs.py,
          services/weekly_owner_summary.py, routers/admin_kashrut.py).
Related:  models/models.py class Producer; migrations 0cfa83f0f53e (weekly),
          a7c3e9d1f5b2 (email_opt_outs, kashrut_reminder_sent_at).
History:  10/12/2026 notifications audit (moved the weekly-summary pair here,
          added the two new columns).
"""

from sqlalchemy import Boolean, DateTime, Text, text
from sqlalchemy.dialects.postgresql import ARRAY

from app.models.utc_datetime import UtcDateTime
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column


class ProducerNotificationColumns:
    # MEH-3079: weekly summary email. opt_out is set by the signed unsubscribe
    # link; sent_at is the idempotency stamp (skip if < 6 days old). Expand-only
    # (ADR-007), migration 0cfa83f0f53e. Sender: services/weekly_owner_summary.
    weekly_summary_opt_out: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    weekly_summary_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # 10/12/2026 notifications audit: the email categories this business
    # stopped from a «להפסקת…» link (services/owner_email_prefs.py KINDS:
    # tips, info_reminders, customer_activity). Empty = everything on, the
    # default. The weekly summary keeps weekly_summary_opt_out above.
    # Mapped[] with mapped_column: SQLAlchemy reads an annotation on a
    # declarative mixin as a Mapped[] declaration and refuses a plain Column
    # under it (MappedAnnotationError).
    email_opt_outs: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, default=list, server_default=text("'{}'::text[]")
    )
    # When the kashrut-expiry WhatsApp (routers/admin_kashrut.py) last went to
    # this business. A second press of the admin button within 7 days skips it.
    kashrut_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # MEH-4467: the owner said «done» about requested_changes (models.py), or
    # was reminded of them. A stamp before changes_requested_at is an older one's.
    changes_done_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    changes_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
