"""what the buyer wants when a product runs out (MEH-4875)

Revision ID: b6e2d9a4c7f1
Revises: a3d7f1c9e5b2
Create Date: 2026-12-26 19:00:00.000000+00:00

One nullable column on product_orders and one on product_order_repeats (each
week's order carries the same choice): «replace» or «ask». NULL = the default,
the product is taken off the order.

Expand-only (ADR-007): no default and no backfill, so no stored row is
rewritten and every stored row meets the new CHECKs. The previous code does
not read or write these columns, so the deploy overlap is safe.

Downgrade drops the constraints and the columns: the choices are lost and the
orders go back to the default, nothing else.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b6e2d9a4c7f1"
down_revision: Union[str, None] = "a3d7f1c9e5b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("product_orders", "product_order_repeats")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(table, sa.Column("runs_out", sa.String(10), nullable=True))
        op.create_check_constraint(
            f"{table}_runs_out_check",
            table,
            "runs_out IS NULL OR runs_out IN ('replace', 'ask')",
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_constraint(f"{table}_runs_out_check", table, type_="check")
        op.drop_column(table, "runs_out")
