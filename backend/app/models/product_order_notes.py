"""
Module:   product_order_notes
Purpose:  A business's private note on one of its customers (MEH-4038), e.g.
          «אלרגיה לאגוזים». One row per (business, phone): the phone is the
          canonical value of product_orders.customer_phone, by which the
          business's customers are grouped.
Touches:  DB table producer_customer_notes. No other side effects.
Does NOT: hold the note on one ORDER — that is product_orders.owner_note
          (models/product_orders.py). Does NOT reach any buyer view or message:
          only routers/product_order_notes.py and
          services/product_order_customers.py read it.
Related:  services/product_order_customers.py (list_customers joins it),
          services/product_order_privacy.py (deleted with the buyer's account),
          alembic revision e8f2b4d6a1c3
History:  MEH-4038 (creation, 30/11/2026)
"""

import uuid

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import CreatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

OWNER_NOTE_MAX = 500


class ProducerCustomerNote(CreatedAt, Base):
    """What the business wrote for itself about one customer. An empty note
    deletes the row, so a row always holds text."""

    __tablename__ = "producer_customer_notes"
    __table_args__ = (
        UniqueConstraint(
            "producer_id", "phone", name="uq_producer_customer_notes_producer_phone"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    note: Mapped[str] = mapped_column(String(OWNER_NOTE_MAX), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
