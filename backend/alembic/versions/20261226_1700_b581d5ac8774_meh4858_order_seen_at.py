"""the business saw the order: product_orders.seen_at

Revision ID: b581d5ac8774
Revises: e4c8a1f7b3d9
Create Date: 2026-12-26 17:00:00.000000+00:00

MEH-4858. The first time the owner's or staff's orders board showed a pending
order, so the buyer's page can say «בית העסק ראה את הבקשה».

Expand-only (ADR-007): one nullable column, no default, no backfill; every
existing order reads as not seen. Downgrade drops it.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b581d5ac8774"
down_revision: Union[str, None] = "e4c8a1f7b3d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_orders",
        sa.Column("seen_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("product_orders", "seen_at")
