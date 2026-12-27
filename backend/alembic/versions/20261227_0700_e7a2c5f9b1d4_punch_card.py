"""punch_card

Revision ID: e7a2c5f9b1d4
Revises: d1b6f8a4c3e7
Create Date: 2026-12-27 07:00:00.000000+00:00

A business can give its repeat customers a gift after a number of orders
(«כרטיסייה ללקוחות»). The stamps are counted from the orders themselves
(services/product_order_punch.py), so no stamp is ever stored.

- producer_order_settings.punch_card_needed SMALLINT NULL, 2..20: the orders
  that fill a card.
- producer_order_settings.punch_card_reward VARCHAR(80) NULL: what she gets.
- producer_order_settings.punch_card_started_at TIMESTAMPTZ NULL: orders handed
  before it do not count. NULL = never switched on.
- producer_order_settings.punch_card_stopped_at TIMESTAMPTZ NULL: when it was
  switched off. The card is on when started_at is set and this is NULL.
- producer_order_settings.punch_card_past_rewards JSONB NULL: [[until, gift], …],
  so a card that filled keeps the gift it was promised after a change of gift.
- product_orders.punch_gift_at TIMESTAMPTZ NULL: on the order that FILLED a
  card, when the business handed the gift over.

Expand-only (ADR-007): nullable columns with no default, so every existing row
reads NULL = no card; Postgres adds them without rewriting a table. The
previous container never reads them.

downgrade() drops them; the cards are gone.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from alembic import op

revision: str = "e7a2c5f9b1d4"
down_revision: Union[str, None] = "d1b6f8a4c3e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SETTINGS = "producer_order_settings"


def upgrade() -> None:
    op.add_column(
        SETTINGS, sa.Column("punch_card_needed", sa.SmallInteger(), nullable=True)
    )
    op.add_column(
        SETTINGS, sa.Column("punch_card_reward", sa.String(length=80), nullable=True)
    )
    op.add_column(
        SETTINGS,
        sa.Column("punch_card_started_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        SETTINGS,
        sa.Column("punch_card_stopped_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        SETTINGS, sa.Column("punch_card_off_spans", postgresql.JSONB(), nullable=True)
    )
    op.add_column(
        SETTINGS,
        sa.Column("punch_card_past_rewards", postgresql.JSONB(), nullable=True),
    )
    op.create_check_constraint(
        "producer_order_settings_punch_needed_check",
        SETTINGS,
        "punch_card_needed BETWEEN 2 AND 20",
    )
    # A card that was ever on says after how many orders and what for.
    op.create_check_constraint(
        "producer_order_settings_punch_whole_check",
        SETTINGS,
        "punch_card_started_at IS NULL OR "
        "(punch_card_needed IS NOT NULL AND punch_card_reward IS NOT NULL)",
    )
    op.add_column(
        "product_orders",
        sa.Column("punch_gift_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("product_orders", "punch_gift_at")
    op.drop_constraint(
        "producer_order_settings_punch_whole_check", SETTINGS, type_="check"
    )
    op.drop_constraint(
        "producer_order_settings_punch_needed_check", SETTINGS, type_="check"
    )
    for column in (
        "punch_card_past_rewards",
        "punch_card_off_spans",
        "punch_card_stopped_at",
        "punch_card_started_at",
        "punch_card_reward",
        "punch_card_needed",
    ):
        op.drop_column(SETTINGS, column)
