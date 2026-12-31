"""
Module:   producer_posts (model)
Purpose:  A short update a business writes on its own page (MEH-4569), like the
          posts on a Google Business Profile: up to 300 characters, one optional
          photo, shown until `expires_at` (7, 30 or 90 days).
Touches:  DB table producer_posts.
Does NOT: hold opening-hour changes or a holiday closure (special_hours and
          vacation_until on producers do that) or a deal (producer_offers).
          Does NOT moderate: routers/producer_posts.py runs the AI check before
          the row is written.
Related:  app/routers/producer_posts.py (owner + admin writes) ·
          app/services/producer_posts.py (the public read on the business page) ·
          app/services/retention_purge.py (deletes rows 90 days past expiry) ·
          backend/alembic/versions/20261210_2100_f3a8c5e1d7b9_meh4569_producer_posts.py
History:  MEH-4569 (creation); MEH-4467 (alert_due_at, 30/12/2026).
"""

import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, Text, text
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

# The longest update, in characters. Mirrored by the CHECK below, by the
# schema (schemas/producer_posts.py) and by the form's counter.
POST_MAX_CHARS = 300


class ProducerPost(Base):
    __tablename__ = "producer_posts"
    __table_args__ = (
        CheckConstraint(
            "char_length(body) BETWEEN 1 AND 300",
            name="producer_posts_body_length_check",
        ),
        # The page reads one business's live posts, newest first; the cap
        # counts the same set. The purge reads expires_at alone.
        Index("ix_producer_posts_producer_id_expires_at", "producer_id", "expires_at"),
        Index("ix_producer_posts_expires_at", "expires_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Naive UTC, like every other expiry here (utc_now).
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    # MEH-4467: an update posted at night or on a rest day tells its followers
    # at 08:00. due NULL: told at once, or nobody to tell; sent: when its
    # alert was handled (services/producer_posts.py).
    alert_due_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    alert_sent_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=text("now()"),
    )
