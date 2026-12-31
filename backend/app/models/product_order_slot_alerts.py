# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_slot_alerts
Purpose:  «לעדכן אותי אם יתפנה»: a signed-in buyer asks for one email when an
          order time that reached the business's cap per slot frees up
          (MEH-3216 follow-up, Sapir 15/12, OpenTable / Resy «Notify»).
Touches:  DB table product_order_slot_alerts. No other side effects.
Does NOT: send the email or decide when (services/product_order_slot_alerts.py).
          Keeps no history: a row is deleted when its email is owed or its
          slot has begun, so a row always means "still waiting".
Related:  alembic revision e4b8c1d7a2f6, routers/product_order_slot_alerts.py
History:  MEH-3216 follow-up (creation, 15/12/2026)
"""

import uuid

from sqlalchemy import ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UtcDateTime
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column


class ProductOrderSlotAlert(Base):
    """One buyer waiting for one full slot of one business. The slot is named
    the way the order menu names it: its start, the kind and the place
    (order_places.place_key), with "" for no place, so the unique key needs no
    NULL handling. Both FKs cascade."""

    __tablename__ = "product_order_slot_alerts"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "producer_id",
            "slot_start",
            "fulfilment",
            "location_key",
            "zone_name",
            name="uq_product_order_slot_alerts_user_slot",
        ),
        # The order tick reads by business.
        Index("ix_product_order_slot_alerts_producer_id", "producer_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    # Aware UTC, as Slot.start (MEH-4443 C3).
    slot_start: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    slot_end: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False
    )  # for the email's «10:00–11:00»
    fulfilment: Mapped[str] = mapped_column(String(10), nullable=False)
    # Slot.place(): the pickup point's id as text, or "".
    location_key: Mapped[str] = mapped_column(String(36), nullable=False, default="")
    # Slot.place(): the delivery zone's name, or "".
    zone_name: Mapped[str] = mapped_column(String(40), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
