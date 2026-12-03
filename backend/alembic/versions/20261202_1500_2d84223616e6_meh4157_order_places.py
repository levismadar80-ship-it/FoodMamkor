"""order windows per pickup point and delivery zone

Revision ID: 2d84223616e6
Revises: c4f2a8d6e1b9
Create Date: 2026-12-02 15:00:00.000000+00:00

Delivery days and pickup points, stage B (Sapir 02/12/2026). A business sets
its pickup points and delivery zones once, and they become the schedule of
its site orders: a weekly ordering window can belong to one pickup point
(`location_id`) or one delivery zone (`zone_name`), and an order (and its
weekly repeat) records which point or zone it was placed for.

Expand-only per ADR-007: four nullable columns, two foreign keys, two CHECKs
that every existing row satisfies (both new columns are NULL on it). Old code
never reads or writes them, so the deploy overlap is safe in both directions.

- `producer_order_windows.location_id` → producer_locations ON DELETE CASCADE:
  a window of a point that was removed is gone with it, never a slot at an
  address that no longer exists.
- `product_orders.pickup_location_id` (and the repeat's) → ON DELETE SET NULL:
  the business's record of what it handed over outlives the point, as
  `product_orders.user_id` outlives the account.
- `zone_name` is String(40), the size of `delivery_areas.zone_name`.

Downgrade drops the columns. Orders lose which point they were for; the
order itself, its slot and its address stay.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers, used by Alembic.
revision: str = "2d84223616e6"
down_revision: Union[str, None] = "c4f2a8d6e1b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ORDER_TABLES = ("product_orders", "product_order_repeats")


def upgrade() -> None:
    op.add_column(
        "producer_order_windows",
        sa.Column(
            "location_id",
            UUID(as_uuid=True),
            sa.ForeignKey("producer_locations.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    op.add_column(
        "producer_order_windows", sa.Column("zone_name", sa.String(40), nullable=True)
    )
    op.create_index(
        "ix_producer_order_windows_location_id",
        "producer_order_windows",
        ["location_id"],
    )
    # A pickup window may name a point, a delivery window a zone; never both,
    # never crossed.
    op.create_check_constraint(
        "producer_order_windows_place_check",
        "producer_order_windows",
        "(location_id IS NULL OR fulfilment = 'pickup') AND "
        "(zone_name IS NULL OR fulfilment = 'delivery')",
    )
    for table in ORDER_TABLES:
        op.add_column(
            table,
            sa.Column(
                "pickup_location_id",
                UUID(as_uuid=True),
                sa.ForeignKey("producer_locations.id", ondelete="SET NULL"),
                nullable=True,
            ),
        )
        op.add_column(
            table, sa.Column("delivery_zone_name", sa.String(40), nullable=True)
        )
        op.create_check_constraint(
            f"{table}_place_check",
            table,
            "(pickup_location_id IS NULL OR fulfilment = 'pickup') AND "
            "(delivery_zone_name IS NULL OR fulfilment = 'delivery')",
        )
    op.create_index(
        "ix_product_orders_pickup_location_id",
        "product_orders",
        ["pickup_location_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_product_orders_pickup_location_id", "product_orders")
    for table in ORDER_TABLES:
        op.drop_constraint(f"{table}_place_check", table, type_="check")
        op.drop_column(table, "delivery_zone_name")
        op.drop_column(table, "pickup_location_id")
    op.drop_constraint(
        "producer_order_windows_place_check", "producer_order_windows", type_="check"
    )
    op.drop_index("ix_producer_order_windows_location_id", "producer_order_windows")
    op.drop_column("producer_order_windows", "zone_name")
    op.drop_column("producer_order_windows", "location_id")
