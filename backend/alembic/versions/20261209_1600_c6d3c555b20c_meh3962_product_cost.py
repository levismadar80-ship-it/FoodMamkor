"""meh3962_product_cost

Revision ID: c6d3c555b20c
Revises: a6b6d4689a56
Create Date: 2026-12-09 16:00:00.000000+00:00

MEH-3962: what one unit of a product costs the business, after Cake it, so the
owner sees «נשאר לכם» on each order. Two optional numbers, the same split the
price calculator uses (lib/pricing-calculator.js): materials and packaging,
and the owner's own work. Sapir 9/12: one cost per product now, recipes later.
Shown to the owner only (OwnerProductOut), never on a public page.

- products.cost_materials_agorot: nullable integer, CHECK 0..1,000,000 (10,000 ₪, the price cap).
- products.cost_labour_agorot: nullable integer, CHECK 0..1,000,000 (10,000 ₪, the price cap).

Expand-only (ADR-007): two nullable columns the previous container never
reads. No backfill: no product has a cost until its owner enters one.

downgrade() drops both columns and every cost entered.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c6d3c555b20c"
down_revision: Union[str, None] = "a6b6d4689a56"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_MAX = 1_000_000  # = a product price cap (10,000 ₪)


def upgrade() -> None:
    for column in ("cost_materials_agorot", "cost_labour_agorot"):
        op.add_column("products", sa.Column(column, sa.Integer(), nullable=True))
        op.create_check_constraint(
            f"products_{column}_check",
            "products",
            f"{column} >= 0 AND {column} <= {_MAX}",
        )


def downgrade() -> None:
    for column in ("cost_labour_agorot", "cost_materials_agorot"):
        op.drop_constraint(f"products_{column}_check", "products", type_="check")
        op.drop_column("products", column)
