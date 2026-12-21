"""meh4293_nationwide_shipping

Revision ID: e5c1a7f3b9d4
Revises: 7e2b4d6a9c13
Create Date: 2026-12-14 09:00:00.000000+00:00

MEH-4293 stage 0 (Sapir 14/12/2026, «מאשרת לעשות הכל בנוסף»; DB changes
pre-approved for ordering work, 29/11): «משלוח לכל הארץ» by post or courier.

Expand-only per ADR-007:
- producer_order_settings: shipping_enabled (false), shipping_fee_agorot,
  shipping_free_above_agorot, shipping_transit_days (all NULL), two CHECKs.
- products.ships (false): only a product marked so can go in a shipping order.
- product_orders.fulfilment CHECK widened with 'shipping'. Windows and weekly
  repeats keep ('pickup', 'delivery'): shipping has no window of its own.
No existing row changes; every new column has a default or is NULL.

Downgrade narrows the CHECK back and drops the columns. It FAILS on purpose
if a shipping order exists: rewriting it to a delivery would invent a
hand-over the buyer never chose.

# DO NOT change _FULFILMENTS without PRODUCT_ORDER_FULFILMENTS in
#        app/models/product_orders.py — tests/test_meh4293_shipping.py
#        compares the two.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5c1a7f3b9d4"
down_revision: Union[str, None] = "7e2b4d6a9c13"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_FULFILMENTS = "'pickup', 'delivery', 'shipping'"
_FULFILMENTS_BEFORE = "'pickup', 'delivery'"
_SETTINGS = "producer_order_settings"


def upgrade() -> None:
    # REUSES: 20261207_1000_d2f6a8c4e1b7_meh4390_custom_requests.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        _SETTINGS,
        sa.Column(
            "shipping_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(_SETTINGS, sa.Column("shipping_fee_agorot", sa.Integer(), nullable=True))
    op.add_column(
        _SETTINGS, sa.Column("shipping_free_above_agorot", sa.Integer(), nullable=True)
    )
    op.add_column(
        _SETTINGS, sa.Column("shipping_transit_days", sa.SmallInteger(), nullable=True)
    )
    op.create_check_constraint(
        "producer_order_settings_shipping_money_check",
        _SETTINGS,
        "(shipping_fee_agorot IS NULL OR shipping_fee_agorot >= 0) AND "
        "(shipping_free_above_agorot IS NULL OR shipping_free_above_agorot > 0)",
    )
    op.create_check_constraint(
        "producer_order_settings_shipping_days_check",
        _SETTINGS,
        "shipping_transit_days IS NULL OR (shipping_transit_days >= 1 AND "
        "shipping_transit_days <= 14)",
    )
    op.add_column(
        "products",
        sa.Column("ships", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.drop_constraint("product_orders_fulfilment_check", "product_orders", type_="check")
    op.create_check_constraint(
        "product_orders_fulfilment_check",
        "product_orders",
        f"fulfilment IN ({_FULFILMENTS})",
    )


def downgrade() -> None:
    op.drop_constraint("product_orders_fulfilment_check", "product_orders", type_="check")
    op.create_check_constraint(
        "product_orders_fulfilment_check",
        "product_orders",
        f"fulfilment IN ({_FULFILMENTS_BEFORE})",
    )
    op.drop_column("products", "ships")
    op.drop_constraint("producer_order_settings_shipping_days_check", _SETTINGS, type_="check")
    op.drop_constraint("producer_order_settings_shipping_money_check", _SETTINGS, type_="check")
    for column in (
        "shipping_transit_days",
        "shipping_free_above_agorot",
        "shipping_fee_agorot",
        "shipping_enabled",
    ):
        op.drop_column(_SETTINGS, column)
