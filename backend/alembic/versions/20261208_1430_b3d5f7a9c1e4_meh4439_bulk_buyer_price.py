"""meh4439_bulk_buyer_price

Revision ID: b3d5f7a9c1e4
Revises: 9b2bfd743731 (re-chained in train 3: was fc48a0f70c23; 9b2bfd743731 reached staging first in #6104)
Create Date: 2026-12-08 14:30:00.000000+00:00

slk.co.il item 2b (MEH-4439): one extra price in a group buy for a participant
whose own order is large (a restaurant, a kindergarten): "from N units in one
order, X per unit". A per-order quantity break, like Shopify B2B volume pricing
and Amazon Business quantity discounts; no buyer roles, no price lists.
Expand-only (ADR-007). Sapir 07/12 22:17 «אפשר גם לעשות», 08/12 14:00 «תסיים
עד הסוף»; plan reviewed by Fable (go with changes) in
/mnt/project-files/slk-features/group-buy-bulk-buyer-plan.md.

- group_buys.bulk_min_units: INTEGER NULL (same type as max_units / quantity).
- group_buys.bulk_price_per_unit: NUMERIC(10,2) NULL.
- CHECK: both NULL, or both set with min >= 2, price > 0 and below the group
  price. Written without the NULL hole (a half-set pair is refused, not
  passed as unknown). No route edits price_per_unit_group, so the cross-column
  clause holds for the row's life.
- NULL in both = no bulk price, which is every existing row.

WHY COLUMNS AND NOT A TABLE: one value per group buy, written with it (same
reason as 46f93af4b4ae).

No backfill, no row rewritten. Downgrade drops the constraint and both columns.

# DO NOT add a server_default or NOT NULL without a separate Expand-Contract
#        ticket (ADR-007). Alembic is the sole schema authority since MEH-267.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b3d5f7a9c1e4"
down_revision: Union[str, None] = "9b2bfd743731"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BULK_CHECK = (
    "(bulk_min_units IS NULL AND bulk_price_per_unit IS NULL) OR "
    "(bulk_min_units IS NOT NULL AND bulk_price_per_unit IS NOT NULL "
    "AND bulk_min_units >= 2 AND bulk_price_per_unit > 0 "
    "AND bulk_price_per_unit < price_per_unit_group)"
)


def upgrade() -> None:
    op.add_column(
        "group_buys", sa.Column("bulk_min_units", sa.Integer(), nullable=True)
    )
    op.add_column(
        "group_buys",
        sa.Column("bulk_price_per_unit", sa.Numeric(10, 2), nullable=True),
    )
    op.create_check_constraint("group_buys_bulk_price_check", "group_buys", BULK_CHECK)


def downgrade() -> None:
    op.drop_constraint("group_buys_bulk_price_check", "group_buys", type_="check")
    op.drop_column("group_buys", "bulk_price_per_unit")
    op.drop_column("group_buys", "bulk_min_units")
