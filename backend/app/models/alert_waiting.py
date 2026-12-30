# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   alert_waiting
Purpose:  One marketing WhatsApp a day to one phone, from all businesses
          together, and the alerts that wait for their turn (MEH-4467).
Touches:  DB tables marketing_whatsapp_days, waiting_alerts.
Does NOT: decide who gets what (services/marketing_whatsapp.py takes the day,
          services/alert_waiting.py sends the waiting ones).
Related:  app/routers/alerts.py _send_once.
History:  MEH-4467 (creation, 30/12/2026)
"""

import uuid

from sqlalchemy import (
    CHAR,
    Column,
    Date,
    ForeignKey,
    Index,
    PrimaryKeyConstraint,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.utils.clock import utc_now


class MarketingWhatsappDay(UpdatedAt, Base):
    """A phone that got its marketing WhatsApp on this Israel day. The key is
    the cap: two senders at once can't both insert it. By phone and not by
    account, because Meta counts by phone and two accounts can share one."""

    __tablename__ = "marketing_whatsapp_days"
    __table_args__ = (
        PrimaryKeyConstraint("phone_hash", "day", name="pk_marketing_whatsapp_days"),
    )

    # A keyed hash (product_order_no_show.phone_hash), not the number.
    phone_hash = Column(CHAR(64), nullable=False)
    day = Column(Date, nullable=False)
    kind = Column(String(40), nullable=False)
    created_at = Column(UtcDateTime, default=utc_now, nullable=False)


class WaitingAlert(UpdatedAt, Base):
    """One business's alert that waits for the customer's next free morning.
    A newer alert of the same business takes the place of the older one."""

    __tablename__ = "waiting_alerts"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "producer_id", name="uq_waiting_alerts_user_producer"
        ),
        Index("ix_waiting_alerts_producer_id", "producer_id"),
        Index("ix_waiting_alerts_post_id", "post_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    producer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    # A deleted update takes its waiting alerts with it.
    post_id = Column(
        UUID(as_uuid=True), ForeignKey("producer_posts.id", ondelete="CASCADE")
    )
    alert_type = Column(String(40), nullable=False)
    # AlertContent as it would have gone out: title, body, url, whatsapp_line.
    content = Column(JSONB, nullable=False)
    created_at = Column(UtcDateTime, default=utc_now, nullable=False)
