"""order place label

Revision ID: 5b7e9a1c3d2f
Revises: d8a3f6c2b1e4
Create Date: 2026-12-02 20:00:00.000000+00:00

Delivery days and pickup points, stage 2b-2a (MEH-4180, Sapir 02/12/2026).
An order records the pickup point or delivery zone it was placed for
(`pickup_location_id` / `delivery_zone_name`, 2d84223616e6). A removed point
sets that id to NULL, so the order also keeps the place as text: «label,
address, city», or the zone's name.

Expand-only per ADR-007: one nullable column. Old code never reads or writes
it, so the deploy overlap is safe in both directions.

Downgrade drops the column. Orders lose the text; the point id, the slot and
the address stay.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5b7e9a1c3d2f"
down_revision: Union[str, None] = "d8a3f6c2b1e4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_orders", sa.Column("place_label", sa.String(255), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("product_orders", "place_label")
