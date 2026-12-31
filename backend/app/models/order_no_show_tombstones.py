# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   order_no_show_tombstones
Purpose:  One row per «לא הגיע» that still counts against a phone when its
          order loses the buyer's details, so the count stays the same.
Touches:  DB table product_order_no_show_tombstones. No other side effects.
Does NOT: hold a phone, a name, a business or an order: only a keyed hash of
          the phone and the day the order was closed. No foreign key.
Related:  services/product_order_no_show.py (the only writer and reader),
          services/retention_purge.py (deletes the row when the no-show stops
          counting), models/rescue.py RescueNoShowTombstone (the same for bags)
History:  MEH-4467 (creation, 27/12/2026)
"""

import uuid

from sqlalchemy import CHAR, Index
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column


class ProductOrderNoShowTombstone(UpdatedAt, Base):
    __tablename__ = "product_order_no_show_tombstones"
    __table_args__ = (
        Index("ix_product_order_no_show_tombstones_phone_hash", "phone_hash"),
        Index("ix_product_order_no_show_tombstones_closed_at", "closed_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    # hex HMAC-SHA256 of the canonical phone, keyed with settings.secret_key
    phone_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    # 00:00 (Israel) of the day the order was closed, and the same in both dates
    # below: an exact time would lead back to the order.
    closed_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now
    )
