"""
Module:    models/producer_staff
Purpose:   Who besides the owner may handle a business's orders. One row per
           invite; an accepted invite is the staff member's access.
Touches:   producer_staff.
Does NOT:  Put anything on the staff member's `users` row. `users.producer_id`
           still means «owner» everywhere (`_has_owner`, the order-email
           recipient, `_own_producer_id`), and this table is what keeps that
           true. Decide what a staff member may do: that is
           services/order_access.py.
Related:   alembic/versions/*_meh3526_producer_staff.py (the schema),
           routers/producer_staff.py (invite, accept, revoke, leave).
History:   MEH-3526 (creation — Sapir 20/11: «עובד להזמנות בלבד»; schema
           approved 21/11).
"""

import uuid

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UpdatedAt, check_in
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

STAFF_ROLES = ("orders",)
STAFF_STATUSES = ("pending", "active", "revoked")
# Which orders a helper gets (services/order_scope.py): all of them, one pickup
# point's, or only the ones sent to the customer.
ORDER_SCOPES = ("all", "point", "deliveries")


class ProducerStaff(UpdatedAt, Base):
    """One invite to handle a business's orders.

    pending → active (the invited person accepted) → revoked (the owner
    removed them, they left, or the account became a business owner). A
    pending row the owner withdraws is deleted, and so is one whose address
    becomes a business owner's (MEH-4138). An expired pending row is not moved; it simply stops counting
    and stops matching, and is deleted a year later (retention_purge.py). `token_hash` is the sha256 of the link's secret and
    is cleared the moment the link is used or withdrawn.
    """

    __tablename__ = "producer_staff"
    __table_args__ = (
        CheckConstraint("role IN ('orders')", name="ck_producer_staff_role"),
        CheckConstraint(
            "status IN ('pending', 'active', 'revoked')",
            name="ck_producer_staff_status",
        ),
        CheckConstraint(
            check_in("orders_scope", ORDER_SCOPES),
            name="producer_staff_orders_scope_check",
        ),
        Index(
            "uq_producer_staff_active_user",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
        Index(
            "uq_producer_staff_live_email",
            "producer_id",
            text("lower(invited_email)"),
            unique=True,
            postgresql_where=text("status IN ('pending', 'active')"),
        ),
        Index(
            "uq_producer_staff_token_hash",
            "token_hash",
            unique=True,
            postgresql_where=text("token_hash IS NOT NULL"),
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
    user_id: Mapped[uuid.UUID | None] = mapped_column(  # MEH-4443 step C: FK index
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    invited_email: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(
        String(20), nullable=False, default="orders", server_default="orders"
    )
    orders_scope: Mapped[str] = mapped_column(
        String(10), nullable=False, default="all", server_default=text("'all'")
    )
    # SET NULL: deleting a point keeps the person, who then gets no orders
    # until the owner chooses again (order_scope.OrderScope).
    pickup_location_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producer_locations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    invited_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,  # MEH-4443 step C: FK index
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    accepted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
