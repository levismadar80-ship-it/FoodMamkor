"""product_order_no_show_tombstones

Revision ID: c3a7e1f9d5b2
Revises: c7e2a9f4d1b8
Create Date: 2026-12-27 10:00:00.000000+00:00

MEH-4467. One row per «לא הגיע» that still counts against a phone when its
order loses the buyer's details: a keyed hash of the phone and the time the
order was closed (models/order_no_show_tombstones.py). No phone, no name, no
business, no order, no foreign key. The nightly purge deletes a row 90 days
after closed_at, when it stops counting.

Expand-only (ADR-007): a new, empty table that the previous release does not
read. No backfill: an order that already lost its phone has nothing to hash.
Downgrade drops the table.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c3a7e1f9d5b2"
down_revision: Union[str, None] = "c7e2a9f4d1b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "product_order_no_show_tombstones"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("phone_hash", sa.CHAR(length=64), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.PrimaryKeyConstraint("id", name=f"pk_{TABLE}"),
    )
    op.create_index(f"ix_{TABLE}_phone_hash", TABLE, ["phone_hash"])
    op.create_index(f"ix_{TABLE}_closed_at", TABLE, ["closed_at"])


def downgrade() -> None:
    op.drop_table(TABLE)
