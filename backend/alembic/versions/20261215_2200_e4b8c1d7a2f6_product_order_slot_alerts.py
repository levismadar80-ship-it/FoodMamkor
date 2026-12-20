"""product_order_slot_alerts

Revision ID: e4b8c1d7a2f6
Revises: 5c1e9a7d3b20
Create Date: 2026-12-15 22:00:00.000000+00:00

MEH-3216 follow-up (Sapir 15/12): «לעדכן אותי אם יתפנה» on an order time that
reached the business's cap per slot. A signed-in buyer asks once; when the
slot has room again one email goes out and the request is deleted. A request
whose slot has begun is deleted without an email.

- product_order_slot_alerts: new table (see app/models/product_order_slot_alerts.py).

Expand-only (ADR-007): a new table that nothing existing reads. The previous
container never touches it.

downgrade() drops the table: waiting buyers get no email, nothing else
changes.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e4b8c1d7a2f6"
down_revision: Union[str, None] = "5c1e9a7d3b20"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "product_order_slot_alerts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column("slot_start", sa.DateTime(), nullable=False),
        sa.Column("slot_end", sa.DateTime(), nullable=False),
        sa.Column("fulfilment", sa.String(length=10), nullable=False),
        sa.Column("location_key", sa.String(length=36), nullable=False),
        sa.Column("zone_name", sa.String(length=40), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        # MEH-4443: every constraint named by the rule in app/database.py.
        sa.PrimaryKeyConstraint("id", name="pk_product_order_slot_alerts"),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_product_order_slot_alerts_user_id_users",
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            ondelete="CASCADE",
            name="fk_product_order_slot_alerts_producer_id_producers",
        ),
        sa.UniqueConstraint(
            "user_id",
            "producer_id",
            "slot_start",
            "fulfilment",
            "location_key",
            "zone_name",
            name="uq_product_order_slot_alerts_user_slot",
        ),
    )
    op.create_index(
        "ix_product_order_slot_alerts_producer_id",
        "product_order_slot_alerts",
        ["producer_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_product_order_slot_alerts_producer_id",
        table_name="product_order_slot_alerts",
    )
    op.drop_table("product_order_slot_alerts")
