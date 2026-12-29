"""product_min_qty_step

Revision ID: c4e8b2d6f0a3
Revises: a9d3f7b1e5c2
Create Date: 2026-12-27 03:00:00.000000+00:00

A business can ask for a minimum quantity of one product and sell it in steps
(six cookies, then twelve). services/product_daily_stock.py refuses a buyer's
order below the minimum or off the step, counted over all the order's lines of
the product.

- products.min_order_qty, products.order_qty_step: SMALLINT NULL, each 2..99
  (one order line holds up to 99), and the minimum is a whole number of steps
  (true when either is NULL).

Expand-only (ADR-007): two nullable columns with no default, so every existing
row reads NULL = no rule and keeps today's behaviour; Postgres adds them
without rewriting the table. The previous container never reads them.

downgrade() drops both; any quantity from 1 can be ordered again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c4e8b2d6f0a3"
down_revision: Union[str, None] = "a9d3f7b1e5c2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECKS = {
    "products_min_order_qty_check": "min_order_qty >= 2 AND min_order_qty <= 99",
    "products_order_qty_step_check": "order_qty_step >= 2 AND order_qty_step <= 99",
    "products_min_order_qty_in_steps_check": "min_order_qty % order_qty_step = 0",
}


def upgrade() -> None:
    for name in ("min_order_qty", "order_qty_step"):
        op.add_column("products", sa.Column(name, sa.SmallInteger(), nullable=True))
    for name, rule in _CHECKS.items():
        op.create_check_constraint(name, "products", rule)


def downgrade() -> None:
    for name in reversed(_CHECKS):
        op.drop_constraint(name, "products", type_="check")
    op.drop_column("products", "order_qty_step")
    op.drop_column("products", "min_order_qty")
