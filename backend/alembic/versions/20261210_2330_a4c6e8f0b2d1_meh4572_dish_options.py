"""Dish options: add-ons and removals a buyer picks per line

Revision ID: a4c6e8f0b2d1
Revises: 5c7e9a1b3d24
Create Date: 2026-12-10 23:30:00.000000+00:00

Refs MEH-4572 (Sapir 10/12: restaurants are joining; «בלי בצל», «תוספת
גבינה +5 ₪»). Two nullable JSONB columns, expand-only per ADR-007:

- products.option_groups: the owner's groups of options for one product,
  each with a min and max choice, each option with a price (0 for a
  removal). JSON on the product and not two tables: the groups are read and
  written only as a whole with their product, never queried on their own.
- product_order_items.options: what the buyer picked on that line, copied
  with names and prices at order time, so a later edit of the menu never
  changes an order already sent.

Downgrade drops both columns.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "a4c6e8f0b2d1"
down_revision: Union[str, None] = "5c7e9a1b3d24"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "products",
        sa.Column("option_groups", postgresql.JSONB(), nullable=True),
    )
    op.add_column(
        "product_order_items",
        sa.Column("options", postgresql.JSONB(), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_column("product_order_items", "options")
    op.drop_column("products", "option_groups")
