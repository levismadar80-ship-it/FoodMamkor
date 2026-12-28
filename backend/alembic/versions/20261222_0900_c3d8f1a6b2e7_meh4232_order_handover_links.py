"""meh4232_order_handover_links

Revision ID: c3d8f1a6b2e7
Revises: e842bbe84449
Create Date: 2026-12-22 09:00:00.000000+00:00

MEH-4232: the private link to one list of orders (one business, one Israel
day, one pickup place or delivery zone) that the owner sends to the pickup
host or the driver. One row per list; a new link replaces its token.

- place_label: the orders' own place_label, "" for orders with no place.
- token_hash: CHAR(64), unique: sha256 of the token, never the token.
- expires_at: 24 hours after the last handover on the list; the daily
  retention purge deletes the row after it.

Expand-only (ADR-007): a new table the previous container never reads.
downgrade() drops it, and every link stops working.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c3d8f1a6b2e7"
down_revision: Union[str, None] = "a7c3e9d1f5b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "order_handover_links",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("fulfilment", sa.String(10), nullable=False),
        sa.Column("place_label", sa.String(255), nullable=False),
        sa.Column("token_hash", sa.CHAR(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        # Named by hand: op.create_table gives an unnamed key Postgres's own
        # name, not the model's (MEH-4443).
        sa.PrimaryKeyConstraint("id", name="pk_order_handover_links"),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name="fk_order_handover_links_producer_id_producers",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "fulfilment IN ('pickup', 'delivery')",
            name="order_handover_links_fulfilment_check",
        ),
        sa.UniqueConstraint(
            "producer_id",
            "day",
            "fulfilment",
            "place_label",
            name="uq_order_handover_links_list",
        ),
        sa.UniqueConstraint("token_hash", name="uq_order_handover_links_token_hash"),
    )
    op.create_index(
        "ix_order_handover_links_expires_at", "order_handover_links", ["expires_at"]
    )


def downgrade() -> None:
    op.drop_table("order_handover_links")
