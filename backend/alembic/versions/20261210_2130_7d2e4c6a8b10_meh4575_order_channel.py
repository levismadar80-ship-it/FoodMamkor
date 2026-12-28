"""product_orders.channel: where a site order came from (QR, WhatsApp, ...)

Revision ID: 7d2e4c6a8b10
Revises: 4adbd83a87df
Re-chained in merge train 10 (11/12/2026): was a7c3e9d1f5b2 on its branch, so one head.
Create Date: 2026-12-10 21:30:00.000000+00:00

MEH-4575 (idea from ntor, Sapir 10/12): the owner's «סיכום החודש» shows how
many site orders came from her QR at the stall, her WhatsApp, Instagram or
Facebook, so she sees what the site brings her.

Expand-only per ADR-007: one nullable column and a CHECK on its values
(NULL passes: «not known», every order before this revision). No backfill:
where an old order came from was never recorded. No index: the month report
reads one business's month, which the existing (producer_id, slot_start)
reads already narrow.

Downgrade drops the constraint and the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "7d2e4c6a8b10"
down_revision: Union[str, None] = "4adbd83a87df"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261209_2200_5c7e9a1b3d24_meh2638_lead_status_changed_at.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "product_orders",
        sa.Column("channel", sa.String(length=10), nullable=True),
    )
    op.create_check_constraint(
        "product_orders_channel_check",
        "product_orders",
        "channel IN ('qr', 'wa', 'ig', 'fb')",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_constraint("product_orders_channel_check", "product_orders", type_="check")
    op.drop_column("product_orders", "channel")
