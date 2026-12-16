"""Timestamps on three train-10 tables (MEH-4460 base rule)

Revision ID: c3e5a7b9d1f2
Revises: a4c6e8f0b2d1
Create Date: 2026-12-11 16:00:00.000000+00:00

Merge train 10. tests/test_table_rules.py asks every new table for
created_at and updated_at; three tables that arrived in this train lacked
them: producer_order_destinations and product_order_destination_deliveries
(MEH-4424) had created_at only, product_option_links (MEH-4572) had neither.

Expand-only per ADR-007: new NOT NULL columns with server_default now(), so
existing rows fill in without a table rewrite and no old code breaks.
Downgrade drops the five columns.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3e5a7b9d1f2"
down_revision: Union[str, None] = "a4c6e8f0b2d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261210_2330_a4c6e8f0b2d1_meh4572_dish_options.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table in (
        "producer_order_destinations",
        "product_order_destination_deliveries",
    ):
        op.add_column(
            table,
            sa.Column(
                "updated_at",
                sa.DateTime(),
                server_default=sa.text("now()"),
                nullable=False,
            ),
        )
    for name in ("created_at", "updated_at"):
        op.add_column(
            "product_option_links",
            sa.Column(
                name,
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
        )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_column("product_option_links", "updated_at")
    op.drop_column("product_option_links", "created_at")
    op.drop_column("product_order_destination_deliveries", "updated_at")
    op.drop_column("producer_order_destinations", "updated_at")
