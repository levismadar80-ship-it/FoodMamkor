"""
Module:   product_restock
Purpose:  «לעדכן אותי»: a signed-in buyer asks for one email when a product
          the business marked «אזל כרגע» is back in stock (MEH-4000
          follow-up, Sapir 29/11).
Touches:  DB table product_restock_requests. No other side effects.
Does NOT: send the email or decide when (services/product_restock.py). Keeps
          no history: a request is deleted when its email is sent, so a row
          always means "still waiting".
Related:  alembic revision c7e1a3f5b9d2, routers/product_restock.py
History:  MEH-4000 follow-up (creation, 29/11/2026)
"""

import uuid

from sqlalchemy import ForeignKey, Index, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column


class ProductRestockRequest(UpdatedAt, Base):
    """One buyer waiting for one product. Both FKs cascade: a deleted account
    or product takes its requests with it."""

    __tablename__ = "product_restock_requests"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "product_id", name="uq_product_restock_requests_user_product"
        ),
        # The owner's count and the send read by product.
        Index("ix_product_restock_requests_product_id", "product_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
