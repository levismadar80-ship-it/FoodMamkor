"""
Module:   product_order_payments
Purpose:  MEH-3962 — the business's own log of what a buyer paid it on one
          order: a deposit, then the balance, each with its amount, how it was
          paid and the day. The sum decides `product_orders.paid_at`.
Touches:  DB table product_order_payments. No other side effects.
Does NOT: move money or record a payment the site took: the buyer pays the
          business directly (ADR-042 §5). Does NOT reach any buyer view:
          only services/product_order_payments.py writes it and
          services/product_order_views.business_view reads it.
Related:  services/product_order_payments.py, routers/product_order_payments.py,
          services/product_order_paid.py (paid_at), alembic revision
          a6b6d4689a56
History:  MEH-3962 (creation, 09/12/2026; idea from Cake it's deposit and
          balance)
"""

import uuid

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    Integer,
    String,
)
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import UtcDateTime
from app.database import Base
from app.utils.clock import utc_now
from datetime import date
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

# A payment log is a few rows (deposit, balance, a correction); 20 is far past
# any real order and stops a runaway client (MEH-3022).
MAX_PAYMENTS_PER_ORDER = 20
MAX_PAYMENT_AGOROT = 10_000_000  # 100,000 in the major unit
# The same methods a business picks on its page («איך משלמים לעסק?»,
# schemas.PAYMENT_METHODS). Not imported from there: a model must not pull the
# schemas package in. tests/test_order_payments.py holds the two equal.
PAYMENT_METHODS = ("bit", "paybox", "bank_transfer", "cash", "credit_card")


def _methods_check() -> str:
    listed = ", ".join(f"'{m}'" for m in PAYMENT_METHODS)
    return f"method IN ({listed})"


class ProductOrderPayment(Base):
    """One payment the business got for one order."""

    __tablename__ = "product_order_payments"
    __table_args__ = (
        CheckConstraint(
            f"amount_agorot > 0 AND amount_agorot <= {MAX_PAYMENT_AGOROT}",
            name="product_order_payments_amount_check",
        ),
        CheckConstraint(_methods_check(), name="product_order_payments_method_check"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_orders.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    amount_agorot: Mapped[int] = mapped_column(Integer, nullable=False)
    # One of PAYMENT_METHODS.
    method: Mapped[str] = mapped_column(String(20), nullable=False)
    # The Israel day the money came in, as the business tells it.
    paid_on: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    # MEH-4460 base rule; a payment row is not edited today (delete + add).
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )
    # Who wrote it: the owner or one of her order staff. SET NULL: deleting
    # that account keeps the business's record.
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4460: an account delete scans by it
    )
