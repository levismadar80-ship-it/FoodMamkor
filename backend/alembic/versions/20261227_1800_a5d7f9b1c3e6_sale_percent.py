"""A sale as a percent off every size of a product

Revision ID: a5d7f9b1c3e6
Revises: e4c6a8d0b2f5
Create Date: 2026-12-27 18:00:00.000000+00:00

Sapir 27/12/2026 approved a discount for products priced by size. A sale on
one is a percent off all its sizes until a date; each size's «במקום» is its
own regular price (app/services/product_sale.py).

- products.sale_percent: 1..90, NULL = none. A sale has this or
  sale_price_agorot, never both; the dates are the ones both already share.

Expand-only per ADR-007: one nullable column, no backfill. The CHECK is added
NOT VALID and then validated in the same transaction, as squawk asks
(precedent: e4c6a8d0b2f5).

downgrade() drops exactly what upgrade() adds; a running percent sale is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a5d7f9b1c3e6"
down_revision: Union[str, None] = "e4c6a8d0b2f5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECK = "products_sale_percent_check"


def upgrade() -> None:
    op.add_column(
        "products", sa.Column("sale_percent", sa.SmallInteger(), nullable=True)
    )
    op.create_check_constraint(
        _CHECK,
        "products",
        "sale_percent IS NULL OR (sale_percent >= 1 AND sale_percent <= 90 "
        "AND sale_price_agorot IS NULL)",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE products VALIDATE CONSTRAINT {_CHECK}")


def downgrade() -> None:
    op.drop_constraint(_CHECK, "products", type_="check")
    op.drop_column("products", "sale_percent")
