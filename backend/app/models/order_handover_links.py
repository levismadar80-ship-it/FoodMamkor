# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   order_handover_links
Purpose:  MEH-4232 — the private link to ONE list of orders: one business, one
          day, one pickup place or delivery zone. The owner sends it to the
          person who hands the orders over (a pickup host, a driver).
Touches:  DB table order_handover_links. No other side effects.
Does NOT: hold the token (only its sha256, services/one_time_secret), any
          order or any buyer's detail: the list is read live, so an order that
          is cancelled or an account that is erased leaves it at once.
Related:  services/order_handover.py (the only writer and reader),
          services/retention_purge.py (deletes the row once it expired)
History:  MEH-4232 (creation, 22/12/2026)
"""

import uuid

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UtcDateTime
from app.utils.clock import utc_now
from datetime import date
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column


class OrderHandoverLink(Base):
    """One live link per list. A new link for the same list replaces the
    token, so the one before it stops working at once."""

    __tablename__ = "order_handover_links"
    __table_args__ = (
        CheckConstraint(
            "fulfilment IN ('pickup', 'delivery')",
            name="order_handover_links_fulfilment_check",
        ),
        # Leads with producer_id, so it also serves the foreign key.
        UniqueConstraint(
            "producer_id",
            "day",
            "fulfilment",
            "place_label",
            name="uq_order_handover_links_list",
        ),
        Index("ix_order_handover_links_expires_at", "expires_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    # The Israel day of the orders' slots.
    day: Mapped[date] = mapped_column(Date, nullable=False)
    fulfilment: Mapped[str] = mapped_column(String(10), nullable=False)
    # The orders' own product_orders.place_label; "" = orders with no place.
    place_label: Mapped[str] = mapped_column(String(255), nullable=False)
    # sha256 hex of the token in the link (one_time_secret.token_hash).
    token_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
