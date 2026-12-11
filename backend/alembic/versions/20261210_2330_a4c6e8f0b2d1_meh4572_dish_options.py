"""Dish options: a business's add-on groups, the dishes that use them, and the picks on an order line

Revision ID: a4c6e8f0b2d1
Revises: 7d2e4c6a8b10
Re-chained in merge train 10 (11/12/2026): was a7c3e9d1f5b2 on its branch, so one head.
Create Date: 2026-12-10 23:30:00.000000+00:00

Refs MEH-4572 (Sapir 10/12: restaurants are joining; «בלי בצל», «תוספת
גבינה +5 ₪»). Expand-only per ADR-007: two new tables and one nullable
column.

- product_option_groups: a group of add-ons or removals that belongs to the
  business («רטבים»), with how many a buyer picks and the options as one
  JSONB list (each with a price, a default mark, stock and prices per size).
  A table and not JSON on the product, so one group is shared by every dish
  that uses it and «אזל» is marked once (the Square and Wolt model).
- product_option_links: which dishes use which group, in order.
- product_order_items.options: what the buyer picked on that line, copied
  with names, prices and counts at order time, so a later edit of the menu
  never changes an order already sent.

Downgrade drops all three.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "a4c6e8f0b2d1"
down_revision: Union[str, None] = "7d2e4c6a8b10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "product_option_groups",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("min_select", sa.SmallInteger(), nullable=False, server_default=sa.text("0")),
        sa.Column("max_select", sa.SmallInteger(), nullable=False, server_default=sa.text("1")),
        sa.Column("max_per_option", sa.SmallInteger(), nullable=False, server_default=sa.text("1")),
        sa.Column("options", postgresql.JSONB(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "min_select >= 0 AND max_select >= 1 AND min_select <= max_select",
            name="product_option_groups_range_check",
        ),
        sa.CheckConstraint(
            "max_per_option >= 1", name="product_option_groups_per_option_check"
        ),
    )
    op.create_index(
        "ix_product_option_groups_producer_id", "product_option_groups", ["producer_id"]
    )
    op.create_table(
        "product_option_links",
        sa.Column(
            "product_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "group_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("product_option_groups.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("position", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    op.create_index(
        "ix_product_option_links_group_id", "product_option_links", ["group_id"]
    )
    op.add_column(
        "product_order_items",
        sa.Column("options", postgresql.JSONB(), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("product_order_items", "options")
    op.drop_index("ix_product_option_links_group_id", table_name="product_option_links")
    op.drop_table("product_option_links")
    op.drop_index(
        "ix_product_option_groups_producer_id", table_name="product_option_groups"
    )
    op.drop_table("product_option_groups")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
