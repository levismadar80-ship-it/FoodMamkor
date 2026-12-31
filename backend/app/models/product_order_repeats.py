"""
Module:   product_order_repeats
Purpose:  A buyer's weekly repeat of an order (MEH-3933, Fischgrund bakery
          27/11): the same lines, the same weekday and time on the Israel
          clock, the same way to get it. An hourly job makes each week's order
          from it, as an ordinary order the business confirms.
Touches:  DB table product_order_repeats. No other side effects.
Does NOT: hold prices — each week's order prices its lines at that day's
          price (services/product_order_create.order_lines). Does NOT make
          orders: services/product_order_repeat.py does.
Related:  app/models/product_orders.py (ProductOrder.repeat_id), alembic
          revision a4c8e2f6b0d1, services/product_order_repeat.py
History:  MEH-3933 (creation, 27/11/2026)
"""

from sqlalchemy import (
    CheckConstraint,
    Index,
    SmallInteger,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB

from app.models.utc_datetime import UpdatedAt, UtcDateTime
from app.database import Base
from app.models.product_orders import OrderBuyerColumns
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
from typing import Any

PRODUCT_ORDER_REPEAT_STATES = ("active", "stopped")
PRODUCT_ORDER_REPEAT_STOPPED_BY = ("customer", "business", "system")


class ProductOrderRepeat(UpdatedAt, OrderBuyerColumns, Base):
    """One weekly repeat. `last_slot_start` is the slot of the latest week it
    made or skipped (naive UTC); the next week is 7 Israel days after it, at
    the same Israel time. `skipped_in_row` counts weeks that could not be made
    since the last one that was; at 3 the repeat stops."""

    __tablename__ = "product_order_repeats"
    __table_args__ = (
        CheckConstraint(
            "runs_out IS NULL OR runs_out IN ('replace', 'ask')",
            name="product_order_repeats_runs_out_check",
        ),
        CheckConstraint(
            "state IN ('active', 'stopped')", name="product_order_repeats_state_check"
        ),
        CheckConstraint(
            "stopped_by IS NULL OR stopped_by IN ('customer', 'business', 'system')",
            name="product_order_repeats_stopped_by_check",
        ),
        CheckConstraint(
            "fulfilment IN ('pickup', 'delivery')",
            name="product_order_repeats_fulfilment_check",
        ),
        CheckConstraint(
            "(pickup_location_id IS NULL OR fulfilment = 'pickup') AND "
            "(delivery_zone_name IS NULL OR fulfilment = 'delivery')",
            name="product_order_repeats_place_check",
        ),
        CheckConstraint(
            "skipped_in_row >= 0", name="product_order_repeats_skipped_check"
        ),
        Index("ix_product_order_repeats_producer_state", "producer_id", "state"),
        Index("ix_product_order_repeats_phone", "customer_phone"),
        # MEH-4443 step C: the two FK columns of OrderBuyerColumns.
        Index("ix_product_order_repeats_user_id", "user_id"),
        Index("ix_product_order_repeats_pickup_location_id", "pickup_location_id"),
    )

    # id, producer_id, user_id, customer_name, customer_phone, fulfilment:
    # OrderBuyerColumns, the same as the order's.
    delivery_city: Mapped[str | None] = mapped_column(String(100), nullable=True)
    delivery_address: Mapped[str | None] = mapped_column(Text, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    runs_out: Mapped[str | None] = mapped_column(
        String(10), nullable=True
    )  # MEH-4875: as the order's
    # [{"product_id", "variant_id" | null, "qty", "note"? (MEH-4073)}], as the order route takes them.
    items: Mapped[Any] = mapped_column(JSONB, nullable=False)
    last_slot_start: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    skipped_in_row: Mapped[int] = mapped_column(
        SmallInteger, default=0, nullable=False, server_default=text("0")
    )
    state: Mapped[str] = mapped_column(
        String(10), default="active", nullable=False, server_default=text("'active'")
    )
    stopped_by: Mapped[str | None] = mapped_column(String(10), nullable=True)
    stopped_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
