"""day orders («יום שלם, השעה בתיאום») and a per-business order horizon

Revision ID: d5a8c1e4f7b2
Revises: e4b7d2a9c1f3
Create Date: 2026-12-03 20:00:00.000000+00:00

MEH-4012 (Sapir 29/11 and 03/12/2026): a business can let buyers pick a day
only, and agree the hour when it confirms; and it chooses how far ahead it
takes orders (14 to 60 days).

producer_order_settings:
  time_mode    'slots' | 'day', NOT NULL DEFAULT 'slots'
  horizon_days 14..60, NOT NULL DEFAULT 14
product_orders:
  time_coordinated            NOT NULL DEFAULT false
  handover_start/handover_end nullable, both or neither, end > start

Expand-only per ADR-007: every column is new, the NOT NULL ones carry a
constant server default (Postgres 11+ adds those without a table rewrite), and
old code never names them. Every existing business stays on 'slots' with the
14-day horizon it had, so nothing changes until a business picks otherwise.

Downgrade drops the columns and their CHECKs; day orders lose their agreed hour
and read as orders for the day's span.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d5a8c1e4f7b2"
down_revision: Union[str, None] = "e4b7d2a9c1f3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "producer_order_settings",
        sa.Column(
            "time_mode",
            sa.String(length=10),
            nullable=False,
            server_default=sa.text("'slots'"),
        ),
    )
    op.add_column(
        "producer_order_settings",
        sa.Column(
            "horizon_days",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("14"),
        ),
    )
    op.create_check_constraint(
        "producer_order_settings_time_mode_check",
        "producer_order_settings",
        "time_mode IN ('slots', 'day')",
    )
    op.create_check_constraint(
        "producer_order_settings_horizon_check",
        "producer_order_settings",
        "horizon_days >= 14 AND horizon_days <= 60",
    )
    op.add_column(
        "product_orders",
        sa.Column(
            "time_coordinated",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "product_orders", sa.Column("handover_start", sa.DateTime(), nullable=True)
    )
    op.add_column(
        "product_orders", sa.Column("handover_end", sa.DateTime(), nullable=True)
    )
    op.create_check_constraint(
        "product_orders_handover_check",
        "product_orders",
        "(handover_start IS NULL AND handover_end IS NULL) OR "
        "(handover_start IS NOT NULL AND handover_end > handover_start)",
    )


def downgrade() -> None:
    op.drop_constraint("product_orders_handover_check", "product_orders", type_="check")
    op.drop_column("product_orders", "handover_end")
    op.drop_column("product_orders", "handover_start")
    op.drop_column("product_orders", "time_coordinated")
    op.drop_constraint(
        "producer_order_settings_horizon_check",
        "producer_order_settings",
        type_="check",
    )
    op.drop_constraint(
        "producer_order_settings_time_mode_check",
        "producer_order_settings",
        type_="check",
    )
    op.drop_column("producer_order_settings", "horizon_days")
    op.drop_column("producer_order_settings", "time_mode")
