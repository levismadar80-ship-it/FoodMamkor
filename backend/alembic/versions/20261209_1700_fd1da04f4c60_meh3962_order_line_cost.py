"""meh3962_order_line_cost

Revision ID: fd1da04f4c60
Revises: c6d3c555b20c
Create Date: 2026-12-09 17:00:00.000000+00:00

MEH-3962: what one unit of a line cost the business, copied from the product
when the order is placed, like its name and price. So «נשאר לכם» on an order
stays what it was when the owner later edits or deletes the product, the way
Shopify's profit reports read the cost recorded at the sale.

- product_order_items.unit_materials_agorot: nullable integer, CHECK 0..1,000,000.
- product_order_items.unit_labour_agorot: nullable integer, CHECK 0..1,000,000.

Null = no cost known for the line: the product had none, the line is a size
(one cost per product, Sapir 9/12), or the order came before this revision.

Expand-only (ADR-007): two nullable columns the previous container never
reads. No backfill: an old order has no cost, and the card says nothing.

downgrade() drops both columns and the copied costs.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "fd1da04f4c60"
down_revision: Union[str, None] = "c6d3c555b20c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLE = "product_order_items"
_MAX = 1_000_000  # = products.cost_*_agorot (c6d3c555b20c)


def upgrade() -> None:
    for column in ("unit_materials_agorot", "unit_labour_agorot"):
        op.add_column(_TABLE, sa.Column(column, sa.Integer(), nullable=True))
        op.create_check_constraint(
            f"{_TABLE}_{column}_check",
            _TABLE,
            f"{column} >= 0 AND {column} <= {_MAX}",
        )


def downgrade() -> None:
    for column in ("unit_labour_agorot", "unit_materials_agorot"):
        op.drop_constraint(f"{_TABLE}_{column}_check", _TABLE, type_="check")
        op.drop_column(_TABLE, column)
