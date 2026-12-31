"""
Module:   models/order_destinations
Purpose:  Where else a business's new orders go besides its own route
          (`producers.phone` + the owner's email): a staff member's phone, a
          second location's inbox, a backup that hears only when an order
          waits too long. One row per destination, and one delivery row per
          (order, kind, destination).
Touches:  DB tables producer_order_destinations,
          product_order_destination_deliveries.
Does NOT: send anything (services/order_destination_outbox.py does). Does NOT
          let a destination answer an order: an order is answered only on
          Mehamakor (ADR-045 §1). Does NOT hold the owner's own route, which
          stays in product_order_notifications until the contract step that
          folds the two lanes into one (ADR-045 «Schema»).
Related:  docs/decisions/ADR-045-order-delivery-routes.md,
          alembic/versions/*_meh4424_order_destinations.py,
          app/services/order_destination_outbox.py,
          tests/test_meh4424_order_destinations.py
History:  MEH-4424 (creation; ADR-045 phase 1)

The deliveries live in their own table and not in product_order_notifications
because that table's unique index is (order_id, kind, channel), and the code
running during a deploy infers its ON CONFLICT from it (ADR-045 «Schema»).
"""

import uuid

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.models.utc_datetime import check_in, UtcDateTime
from app.database import Base
from app.models.producer_staff import ORDER_SCOPES
from app.models.product_orders import OutboxRowColumns
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

ORDER_DESTINATION_CHANNELS = ("whatsapp", "email")
# 1 = hears every new order at once; 2 = a backup, hears it only when the
# order is still unanswered at the business reminder (4 active hours).
ORDER_DESTINATION_STEPS = (1, 2)
ORDER_DESTINATION_PAUSE_REASONS = ("failures", "opted_out")
ORDER_DESTINATION_DELIVERY_KINDS = (
    "new_order",
    "buyer_cancelled",
    # MEH-4467: the buyer accepted the change; the order expired unanswered by
    # the business; it expired with the business's change unanswered.
    "change_accepted",
    "expired",
    "change_unanswered",
)
ORDER_DESTINATION_DELIVERY_OUTCOMES = ("pending", "sent", "failed", "skipped")
# A destination is paused after this many deliveries in a row failed for a
# reason tied to its address (ADR-045 §3).
ORDER_DESTINATION_PAUSE_AFTER = 3


class ProducerOrderDestination(Base):
    """One more place a business's new orders go (ADR-045 §2).

    A destination receives orders only once `verified_at` is set, and stops
    when `paused_at` or `removed_at` is set; the delivery code re-reads all
    three at send time. Removal is soft so the record of who received an
    order's `new_order` survives for the cancel fan-out.
    """

    __tablename__ = "producer_order_destinations"
    __table_args__ = (
        CheckConstraint(
            check_in("channel", ORDER_DESTINATION_CHANNELS),
            name="producer_order_destinations_channel_check",
        ),
        CheckConstraint(
            "step IN (1, 2)",  # ORDER_DESTINATION_STEPS
            name="producer_order_destinations_step_check",
        ),
        CheckConstraint(
            "failures >= 0", name="producer_order_destinations_failures_check"
        ),
        CheckConstraint(
            check_in("pause_reason", ORDER_DESTINATION_PAUSE_REASONS)
            + " OR pause_reason IS NULL",
            name="producer_order_destinations_pause_reason_check",
        ),
        CheckConstraint(
            check_in("orders_scope", ORDER_SCOPES),
            name="producer_order_destinations_orders_scope_check",
        ),
        Index(
            "uq_producer_order_destinations_address",
            "producer_id",
            "channel",
            "address",
            unique=True,
            postgresql_where=text("removed_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    channel: Mapped[str] = mapped_column(String(10), nullable=False)
    # E.164 digits without «+» for WhatsApp (canonical_il_msisdn), a
    # lower-cased address for email.
    address: Mapped[str] = mapped_column(String(254), nullable=False)
    label: Mapped[str | None] = mapped_column(String(60), nullable=True)
    step: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=1, server_default=text("1")
    )
    # MEH-4467: which orders it gets (services/order_scope.py).
    orders_scope: Mapped[str] = mapped_column(
        String(10), nullable=False, default="all", server_default=text("'all'")
    )
    # Only orders collected at this pickup point. CASCADE, not SET NULL as on
    # orders: a branch's destination must never widen to every order.
    pickup_location_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_locations.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    # An order-staff member's own destination. Revoking an active member
    # keeps the producer_staff row (status «revoked»), so CASCADE fires only
    # when a pending invite is deleted: the delivery code treats a member who
    # is not «active» as removed, when owing and at send time (ADR-045 §2).
    staff_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_staff.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    verified_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # MEH-4424: the pending proof that the person on the destination agreed
    # (a WhatsApp code they send us, or an email token confirmed by POST).
    # A hash only, never the code; cleared once verified.
    verify_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    verify_expires_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    failures: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=0, server_default=text("0")
    )
    paused_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    # Why it was paused: an opt-out is the person's choice and the owner can
    # not lift it; a failure pause the owner can (ADR-045 §3).
    pause_reason: Mapped[str | None] = mapped_column(String(20), nullable=True)
    removed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, nullable=False
    )
    # MEH-4460 base rule (train 10).
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
        server_default=text("now()"),
    )


class ProductOrderDestinationDelivery(OutboxRowColumns, Base):
    """One message an order owes one destination. The same promise as a
    product_order_notifications row, one lane over (ADR-045 «Schema»); the
    delivery columns come from OutboxRowColumns."""

    __tablename__ = "product_order_destination_deliveries"
    __table_args__ = (
        CheckConstraint(
            check_in("kind", ORDER_DESTINATION_DELIVERY_KINDS),
            name="product_order_destination_deliveries_kind_check",
        ),
        CheckConstraint(
            check_in("outcome", ORDER_DESTINATION_DELIVERY_OUTCOMES),
            name="product_order_destination_deliveries_outcome_check",
        ),
        Index(
            "uq_product_order_destination_deliveries_once",
            "order_id",
            "kind",
            "destination_id",
            unique=True,
        ),
        Index(
            "ix_product_order_destination_deliveries_due",
            "send_after",
            postgresql_where=text("outcome = 'pending'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    destination_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_order_destinations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    # MEH-4460 base rule (train 10); created_at comes from OutboxRowColumns.
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
        server_default=text("now()"),
    )
