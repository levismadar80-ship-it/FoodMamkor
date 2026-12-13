"""group_buy_price_tiers

Revision ID: 46f93af4b4ae
Revises: d2f6a8c4e1b7
Create Date: 2026-12-08 00:30:00.000000+00:00

slk.co.il item 2: price tiers for group buys (the price drops as the group
buys more units). Expand-only (ADR-007). Approved by Sapir 08/12/2026 00:20
(«מאשרת מה שתחליט», after a Fable review of the plan in
/mnt/project-files/slk-features/group-buy-tiers-plan.md).

- group_buys.price_tiers: JSONB NULL. Up to 3 lower prices, each reached when
  the group's committed units reach its min_units:
  [{"min_units": int >= 2, "price": "12.50"}, …], min_units strictly rising,
  price strictly falling and below price_per_unit_group. Validated by the
  stage-B write path (none writes it yet); the CHECK holds only that the
  value is an array, and services/group_buy_pricing.py skips a bad row.
- group_buys.final_price_per_unit: NUMERIC(10,2) NULL. The price per unit
  frozen once at the deadline (the industry rule: everyone pays the lowest
  price the group reached when it closes, and nobody pays before). Ledger and
  refunds read it when set.
- NULL in both = no tiers, which is every existing row: nothing reads
  differently.

WHY COLUMNS AND NOT A TABLE: the tiers belong to one group buy and are written
with it; a new table would also need EXPECTED_TABLES in the PR-checks workflow,
which CC cannot edit (precedent b7d9f1a3c5e8, MEH-3703).

No backfill, no row rewritten. Downgrade drops both columns.

# DO NOT add a server_default or NOT NULL without a separate Expand-Contract
#        ticket (ADR-007). Alembic is the sole schema authority since MEH-267.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "46f93af4b4ae"
down_revision: Union[str, None] = "d2f6a8c4e1b7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "group_buys", sa.Column("price_tiers", postgresql.JSONB(), nullable=True)
    )
    op.create_check_constraint(
        "group_buys_price_tiers_check",
        "group_buys",
        "price_tiers IS NULL OR jsonb_typeof(price_tiers) = 'array'",
    )
    op.add_column(
        "group_buys",
        sa.Column("final_price_per_unit", sa.Numeric(10, 2), nullable=True),
    )
    op.create_check_constraint(
        "group_buys_final_price_check",
        "group_buys",
        "final_price_per_unit IS NULL OR final_price_per_unit > 0",
    )


def downgrade() -> None:
    op.drop_constraint("group_buys_final_price_check", "group_buys", type_="check")
    op.drop_column("group_buys", "final_price_per_unit")
    op.drop_constraint("group_buys_price_tiers_check", "group_buys", type_="check")
    op.drop_column("group_buys", "price_tiers")
