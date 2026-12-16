"""producers.reservation_url: the business's table-booking link

Revision ID: d4b8e2f6a1c3
Revises: d6b2f8a4c1e7
Re-chained in merge train 9 (11/12/2026): was a7c3e9d1f5b2 (on its branch), so one head.
Create Date: 2026-12-10 23:00:00.000000+00:00

MEH-4564 (Sapir 10/12, research «מה לאמץ מפרופיל העסק של גוגל», item 2): a
restaurant or café can link its booking system (Ontopo, Tabit…), shown as a
contact channel and selectable as the main button, the way Google Business
Profile, Apple Maps and TripAdvisor show «Reserve».

Expand-only per ADR-007: one nullable column, same type and length as its
sibling link `external_order_form`. No backfill, no index (read with the row).

Downgrade drops the column.

Re-pointed 11/12 from 5c7e9a1b3d24 to a7c3e9d1f5b2, the staging head after
MEH-4563, MEH-4571, MEH-3034 and the owner e-mail opt-outs merged.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d4b8e2f6a1c3"
down_revision: Union[str, None] = "d6b2f8a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column("reservation_url", sa.String(length=500), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_column("producers", "reservation_url")
