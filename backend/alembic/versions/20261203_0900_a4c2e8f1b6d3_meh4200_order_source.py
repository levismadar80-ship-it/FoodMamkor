"""order source

Revision ID: a4c2e8f1b6d3
Revises: e5b7c3d9a1f4
Create Date: 2026-12-03 09:00:00.000000+00:00

Delivery days and pickup points, stage 3c (MEH-4200, Sapir 02/12/2026): a
business adds an order it took by phone, WhatsApp or at the stall, so all its
orders are on one list. `source` says who wrote the order: "site" (the buyer)
or "owner" (the business). An owner order is born confirmed and owes the buyer
no message.

Expand-only per ADR-007: one NOT NULL column with a constant server default
(Postgres 11+ adds it without a table rewrite), and a CHECK on its two values.
Old code never names the column, and the default fills it for every row old
code writes, so the deploy overlap is safe in both directions.

Downgrade drops the CHECK and the column. Owner orders then read as site
orders, and the buyer messages of their later moves would be owed again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a4c2e8f1b6d3"
down_revision: Union[str, None] = "e5b7c3d9a1f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_orders",
        sa.Column(
            "source", sa.String(10), nullable=False, server_default=sa.text("'site'")
        ),
    )
    op.create_check_constraint(
        "product_orders_source_check",
        "product_orders",
        "source IN ('site', 'owner')",
    )


def downgrade() -> None:
    op.drop_constraint("product_orders_source_check", "product_orders", type_="check")
    op.drop_column("product_orders", "source")
