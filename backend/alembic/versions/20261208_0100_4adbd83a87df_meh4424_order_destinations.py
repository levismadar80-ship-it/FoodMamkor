"""order destinations: producer_order_destinations +
product_order_destination_deliveries

Revision ID: 4adbd83a87df
Revises: 654539e3d1c9
Create Date: 2026-12-08 01:00:00.000000+00:00

MEH-4424, ADR-045 phase 1. Written on the night rule of 07→08/12/2026
(«מאשרת מה שתחליט»), after Fable reviewed the plan; still waits for Sapir's
OK on the revision before merge (workflow rule 38). A business
can add places its new orders go besides its own route: a staff member's
phone, a branch's inbox, a backup that hears only when an order waits.

Expand-only per ADR-007: two new tables, nothing existing is touched. The
deliveries get a table of their own instead of a column on
product_order_notifications, because that table's unique index
(order_id, kind, channel) is what the running code's ON CONFLICT infers from;
swapping it would fail order creation for the length of a deploy (ADR-045
«Schema»). EXPECTED_TABLES +2.

Downgrade drops both tables; every destination and its delivery record is
lost, and orders go to the owner's route only, as before.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "4adbd83a87df"
down_revision: Union[str, None] = "654539e3d1c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261207_1000_d2f6a8c4e1b7_meh4390_custom_requests.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "producer_order_destinations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("channel", sa.String(length=10), nullable=False),
        sa.Column("address", sa.String(length=254), nullable=False),
        sa.Column("label", sa.String(length=60), nullable=True),
        sa.Column(
            "step", sa.SmallInteger(), nullable=False, server_default=sa.text("1")
        ),
        sa.Column(
            "pickup_location_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producer_locations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "staff_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producer_staff.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("verified_at", sa.DateTime(), nullable=True),
        sa.Column("verify_hash", sa.String(length=64), nullable=True),
        sa.Column("verify_expires_at", sa.DateTime(), nullable=True),
        sa.Column(
            "failures",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("paused_at", sa.DateTime(), nullable=True),
        sa.Column("pause_reason", sa.String(length=20), nullable=True),
        sa.Column("removed_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "channel IN ('whatsapp', 'email')",
            name="producer_order_destinations_channel_check",
        ),
        sa.CheckConstraint(
            "step IN (1, 2)", name="producer_order_destinations_step_check"
        ),
        sa.CheckConstraint(
            "failures >= 0", name="producer_order_destinations_failures_check"
        ),
        sa.CheckConstraint(
            "pause_reason IN ('failures', 'opted_out') OR pause_reason IS NULL",
            name="producer_order_destinations_pause_reason_check",
        ),
    )
    op.create_index(
        "ix_producer_order_destinations_producer_id",
        "producer_order_destinations",
        ["producer_id"],
    )
    op.create_index(
        "ix_producer_order_destinations_pickup_location_id",
        "producer_order_destinations",
        ["pickup_location_id"],
    )
    op.create_index(
        "ix_producer_order_destinations_staff_id",
        "producer_order_destinations",
        ["staff_id"],
    )
    op.create_index(
        "uq_producer_order_destinations_address",
        "producer_order_destinations",
        ["producer_id", "channel", "address"],
        unique=True,
        postgresql_where=sa.text("removed_at IS NULL"),
    )

    op.create_table(
        "product_order_destination_deliveries",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "order_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("product_orders.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "destination_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producer_order_destinations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column(
            "outcome",
            sa.String(length=10),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.Column("send_after", sa.DateTime(), nullable=False),
        sa.Column(
            "attempts", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.Column("last_error", sa.String(length=20), nullable=True),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "kind IN ('new_order', 'buyer_cancelled')",
            name="product_order_destination_deliveries_kind_check",
        ),
        sa.CheckConstraint(
            "outcome IN ('pending', 'sent', 'failed', 'skipped')",
            name="product_order_destination_deliveries_outcome_check",
        ),
    )
    op.create_index(
        "ix_product_order_destination_deliveries_destination_id",
        "product_order_destination_deliveries",
        ["destination_id"],
    )
    op.create_index(
        "uq_product_order_destination_deliveries_once",
        "product_order_destination_deliveries",
        ["order_id", "kind", "destination_id"],
        unique=True,
    )
    op.create_index(
        "ix_product_order_destination_deliveries_due",
        "product_order_destination_deliveries",
        ["send_after"],
        postgresql_where=sa.text("outcome = 'pending'"),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_table("product_order_destination_deliveries")
    op.drop_table("producer_order_destinations")
