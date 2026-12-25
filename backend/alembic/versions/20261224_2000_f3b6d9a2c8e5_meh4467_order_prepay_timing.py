"""meh4467_order_prepay_timing

Revision ID: f3b6d9a2c8e5
Revises: a6d2f8b4c1e7
Create Date: 2026-12-24 20:00:00.000000+00:00

EXPAND only: one nullable column, nothing existing is touched
(Sapir asked for it on 24/12/2026, 21:50 Israel time).

An order keeps how it is paid from the moment the business takes it on, as a
bag and a group-buy join already do (c5e7a9b1d3f4, MEH-3897). Without it, a
business that stopped taking money ahead after a buyer had paid got no line
about a refund when the order was cancelled, and neither did the buyer.

  - `product_orders.prepay_timing`  VARCHAR(10) NULL
    'advance' | 'deposit' (ahead, with the business's link or without) |
    'counter' (when it is handed over). NULL = not taken on yet, or taken on
    before this revision; no backfill, the reader falls back to the
    business's settings for those rows.
"""

import sqlalchemy as sa
from alembic import op

revision = "f3b6d9a2c8e5"
down_revision = "a6d2f8b4c1e7"
branch_labels = None
depends_on = None

_CHECK = "prepay_timing IS NULL OR prepay_timing IN ('advance', 'deposit', 'counter')"


def upgrade() -> None:
    op.add_column(
        "product_orders", sa.Column("prepay_timing", sa.String(10), nullable=True)
    )
    op.create_check_constraint(
        "product_orders_prepay_timing_check", "product_orders", _CHECK
    )


def downgrade() -> None:
    op.drop_constraint("product_orders_prepay_timing_check", "product_orders")
    op.drop_column("product_orders", "prepay_timing")
