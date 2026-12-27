"""A percent off from a quantity, in up to three steps, on a product

Revision ID: e4c6a8d0b2f5
Revises: d8b2f4a6c0e3
Create Date: 2026-12-27 14:00:00.000000+00:00

Sapir 27/12/2026 asked for a quantity discount in percent and in steps
(«10% from 5 units, 15% from 10») beside «3 ב-100». The server prices it
(app/services/product_multi_buy.py) and keeps the saving in the order line's
existing discount_agorot.

- products.qty_discounts: [{"min_qty": 5, "percent": 10}, …], at most three,
  both rising; NULL = none. A product has this or «3 ב-100», never both.

Expand-only per ADR-007: one nullable column, no backfill. The CHECK is added
NOT VALID and then validated in the same transaction, as squawk asks
(precedent: d8b2f4a6c0e3).

downgrade() drops exactly what upgrade() adds; the discounts are lost (an
order's stored savings stay).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e4c6a8d0b2f5"
down_revision: Union[str, None] = "d8b2f4a6c0e3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECK = "products_qty_discounts_check"


def upgrade() -> None:
    op.add_column(
        "products",
        sa.Column("qty_discounts", postgresql.JSONB(none_as_null=True), nullable=True),
    )
    op.create_check_constraint(
        _CHECK,
        "products",
        "qty_discounts IS NULL OR "
        "(jsonb_typeof(qty_discounts) = 'array' AND multi_buy_qty IS NULL)",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE products VALIDATE CONSTRAINT {_CHECK}")


def downgrade() -> None:
    op.drop_constraint(_CHECK, "products", type_="check")
    op.drop_column("products", "qty_discounts")
