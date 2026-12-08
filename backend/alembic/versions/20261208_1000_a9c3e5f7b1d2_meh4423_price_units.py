"""meh4423_price_units

Revision ID: a9c3e5f7b1d2
Revises: e8a4c2f6b1d9
Create Date: 2026-12-08 10:00:00.000000+00:00

MEH-4423 (business-types audit, item 3). Expand-only (ADR-007): six more
values for the existing `price_unit` column, on both tables that carry it —
`products` and the order-line snapshot `product_order_items`:
jar «לצנצנת», liter «לליטר», tray «למגש», pan «לתבנית», loaf «לכיכר»,
person «לאדם». No column is added, no row changes, no backfill: every
existing row already holds a value the new CHECK still allows. Same shape as
e4b8d2f6a1c3 (pack, MEH-3474).

Downgrade narrows the CHECK back. It FAILS on purpose if any row already
uses a new unit — rewriting those rows to 'unit' would silently change what a
business wrote. Move them by hand first if a downgrade is ever needed.

# DO NOT change _UNITS without PRODUCT_PRICE_UNITS in
#        app/models/product_orders.py — tests/test_meh4423_price_units.py
#        compares the two.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a9c3e5f7b1d2"
down_revision: Union[str, None] = "e8a4c2f6b1d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_UNITS = "'unit', 'kg', '100g', 'bottle', 'box', 'pack', 'jar', 'liter', 'tray', 'pan', 'loaf', 'person'"
_UNITS_BEFORE = "'unit', 'kg', '100g', 'bottle', 'box', 'pack'"

_CHECKS = (
    ("products_price_unit_check", "products"),
    ("product_order_items_price_unit_check", "product_order_items"),
)


def upgrade() -> None:
    for name, table in _CHECKS:
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, f"price_unit IN ({_UNITS})")


def downgrade() -> None:
    for name, table in _CHECKS:
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, f"price_unit IN ({_UNITS_BEFORE})")
