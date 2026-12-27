"""an order keeps the cancel window it was made under

Revision ID: c6d1f8b3a5e7
Revises: b581d5ac8774
Create Date: 2026-12-27 00:00:00.000000+00:00

MEH-4467. The hours a buyer has to cancel were read from the business's
settings on every look, so asking for more notice shortened the window of
orders already made. The order now keeps the value of its day.

Expand-only (ADR-007): one nullable column, no backfill. NULL reads as before.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c6d1f8b3a5e7"
down_revision: Union[str, None] = "b581d5ac8774"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_orders",
        sa.Column("cancel_cutoff_hours", sa.SmallInteger(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("product_orders", "cancel_cutoff_hours")
