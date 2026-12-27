"""«3 ב-100»: a quantity price on a product, and the saving on the order line

Revision ID: d8b2f4a6c0e3
Revises: f6a2c8e4b1d7
Create Date: 2026-12-27 02:00:00.000000+00:00

Sapir 26/12/2026 approved bundles and «3 ב-100» on product orders (Shopify
ideas, item 4). The server prices the deal (app/services/product_multi_buy.py)
and keeps the saving on the order line, so every total reads one sum.

- products.multi_buy_qty: how many make a set, 2..20; NULL = no deal.
- products.multi_buy_price_agorot: the price of a set, up to 10,000 ₪.
  Both NULL or both set.
- product_order_items.discount_agorot: what the deal took off this line;
  0 on every stored line, which is what they were charged.

Expand-only per ADR-007: two nullable product columns, and one order-line
column with a constant default (Postgres 11+ rewrites no row; the previous
release's INSERT, which names no such column, gets 0). The CHECKs are added
NOT VALID and then validated in the same transaction, as squawk asks
(precedent: d4f7b1c9e6a2).

downgrade() drops exactly what upgrade() adds; deals and stored savings are
lost (an order's totals keep the amount already charged).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d8b2f4a6c0e3"
down_revision: Union[str, None] = "f6a2c8e4b1d7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_MAX = 1_000_000  # 10,000 ₪ in agorot, the price cap
_PRODUCT_CHECK = "products_multi_buy_check"
_LINE_CHECK = "product_order_items_discount_check"


def upgrade() -> None:
    op.add_column(
        "products", sa.Column("multi_buy_qty", sa.SmallInteger(), nullable=True)
    )
    op.add_column(
        "products", sa.Column("multi_buy_price_agorot", sa.Integer(), nullable=True)
    )
    op.create_check_constraint(
        _PRODUCT_CHECK,
        "products",
        "(multi_buy_qty IS NULL AND multi_buy_price_agorot IS NULL) OR "
        "(multi_buy_qty >= 2 AND multi_buy_qty <= 20 "
        f"AND multi_buy_price_agorot >= 1 AND multi_buy_price_agorot <= {_MAX})",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE products VALIDATE CONSTRAINT {_PRODUCT_CHECK}")
    op.add_column(
        "product_order_items",
        sa.Column(
            "discount_agorot",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.create_check_constraint(
        _LINE_CHECK,
        "product_order_items",
        "discount_agorot >= 0",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE product_order_items VALIDATE CONSTRAINT {_LINE_CHECK}")


def downgrade() -> None:
    op.drop_constraint(_LINE_CHECK, "product_order_items", type_="check")
    op.drop_column("product_order_items", "discount_agorot")
    op.drop_constraint(_PRODUCT_CHECK, "products", type_="check")
    op.drop_column("products", "multi_buy_price_agorot")
    op.drop_column("products", "multi_buy_qty")
