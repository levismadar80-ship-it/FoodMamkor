"""product_pairs_with

Revision ID: d1b6f8a4c3e7
Revises: c4e8b2d6f0a3
Create Date: 2026-12-27 05:00:00.000000+00:00

A business can name up to three of its own products that go with one («מתאים
גם»). The order sheet offers them beside it, and nowhere picks them by itself.

- products.pairs_with: UUID[] NULL, at most 3. Ids and not a foreign key: they
  are only ever read against the order menu, so a deleted or closed product
  drops out with no cleanup.

Expand-only (ADR-007): one nullable column with no default, so every existing
row reads NULL = none; Postgres adds it without rewriting the table. The
previous container never reads it.

downgrade() drops it; the sheet offers nothing.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d1b6f8a4c3e7"
down_revision: Union[str, None] = "c4e8b2d6f0a3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "products",
        sa.Column(
            "pairs_with",
            postgresql.ARRAY(postgresql.UUID(as_uuid=True)),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        "products_pairs_with_check", "products", "cardinality(pairs_with) <= 3"
    )


def downgrade() -> None:
    op.drop_constraint("products_pairs_with_check", "products", type_="check")
    op.drop_column("products", "pairs_with")
