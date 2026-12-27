"""What one option of a product costs the business

Revision ID: c8e1a4d6f2b9
Revises: a5d7f9b1c3e6
Create Date: 2026-12-27 19:00:00.000000+00:00

Sapir 27/12/2026 approved an optional cost for each size or flavour, so «נשאר
לכם» can also be counted for a product priced by size.

- product_variants.cost_agorot: 0..1,000,000, NULL = not filled. One sum,
  materials and her own work together. Owner-only: no public schema has it.

Expand-only per ADR-007: one nullable column, no backfill. The CHECK is added
NOT VALID and then validated in the same transaction, as squawk asks
(precedent: a5d7f9b1c3e6).

downgrade() drops exactly what upgrade() adds; the costs filled in are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c8e1a4d6f2b9"
down_revision: Union[str, None] = "a5d7f9b1c3e6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECK = "product_variants_cost_check"


def upgrade() -> None:
    op.add_column(
        "product_variants", sa.Column("cost_agorot", sa.Integer(), nullable=True)
    )
    op.create_check_constraint(
        _CHECK,
        "product_variants",
        "cost_agorot IS NULL OR (cost_agorot >= 0 AND cost_agorot <= 1000000)",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE product_variants VALIDATE CONSTRAINT {_CHECK}")


def downgrade() -> None:
    op.drop_constraint(_CHECK, "product_variants", type_="check")
    op.drop_column("product_variants", "cost_agorot")
