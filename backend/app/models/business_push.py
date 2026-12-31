"""
Module:   models/business_push
Purpose:  MEH-4650 — the browsers (phone, computer) on which a business's
          owner or order staff asked to hear a new order as a Web Push.
Touches:  DB table business_push_subscriptions. No other side effects.
Does NOT: send anything (services/business_push.py does). Does NOT hold a
          consumer's favorite alert subscription (favorite_alerts.push_subscription).
Related:  routers/business_push.py (save / read / remove),
          services/product_order_outbox.py (_handle calls the sender),
          alembic revision a7c4e2f9b1d3
History:  MEH-4650 (creation, 17/12/2026)

One row per browser: `endpoint` is unique, so the same browser saved again
updates its keys instead of adding a row, and a browser signed in to another
business moves to it.
"""

import uuid

from sqlalchemy import DateTime, ForeignKey, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
from typing import Any


class BusinessPushSubscription(Base):
    """One browser that hears this business's new orders."""

    __tablename__ = "business_push_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # The push service URL of this browser (unique per browser).
    endpoint: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Who turned it on: the owner or a staff member. Read again at send time,
    # so subsequent authorization checks exclude revoked staff.
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # The browser's PushSubscription JSON: {endpoint, keys: {p256dh, auth}}.
    subscription: Mapped[Any] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
