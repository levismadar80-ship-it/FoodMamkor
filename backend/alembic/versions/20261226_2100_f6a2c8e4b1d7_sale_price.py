"""sale price on a product: «במקום X ₪» with a true prior price

Revision ID: f6a2c8e4b1d7
Revises: f2d6b9e4a1c7
Create Date: 2026-12-26 21:00:00.000000+00:00

Sapir 26/12/2026 approved the sale price (Shopify ideas, item 3). The prior
price shown is the product's own regular price, never typed by the owner.

- products.sale_price_agorot: the price while the sale runs, 0..10,000 ₪.
- products.sale_started_at / sale_ends_at: when it runs. sale_ends_at stays
  after the end, so the next sale waits 30 days at the regular price.
- products.price_changed_at: the last change of the regular price, set by
  the model (app/services/product_sale.py). NULL on existing rows = unknown,
  read as updated_at; no backfill.

Expand-only per ADR-007: four nullable columns with no default (no rewrite)
and a CHECK on a column that is NULL on every existing row.

downgrade() drops exactly what upgrade() adds; running sales are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f6a2c8e4b1d7"
down_revision: Union[str, None] = "f2d6b9e4a1c7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_MAX = 1_000_000  # 10,000 ₪ in agorot, the price cap


def upgrade() -> None:
    op.add_column(
        "products", sa.Column("sale_price_agorot", sa.Integer(), nullable=True)
    )
    op.create_check_constraint(
        "products_sale_price_agorot_check",
        "products",
        f"sale_price_agorot >= 0 AND sale_price_agorot <= {_MAX}",
    )
    for column in ("sale_started_at", "sale_ends_at", "price_changed_at"):
        op.add_column(
            "products", sa.Column(column, sa.DateTime(timezone=True), nullable=True)
        )


def downgrade() -> None:
    for column in ("price_changed_at", "sale_ends_at", "sale_started_at"):
        op.drop_column("products", column)
    op.drop_constraint("products_sale_price_agorot_check", "products", type_="check")
    op.drop_column("products", "sale_price_agorot")
