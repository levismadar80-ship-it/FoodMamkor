"""producers.reservation_url: the business's table-booking link

Revision ID: d4b8e2f6a1c3
Revises: 5c7e9a1b3d24
Create Date: 2026-12-10 23:00:00.000000+00:00

MEH-4564 (Sapir 10/12, research «מה לאמץ מפרופיל העסק של גוגל», item 2): a
restaurant or café can link its booking system (Ontopo, Tabit…), shown as a
contact channel and selectable as the main button, the way Google Business
Profile, Apple Maps and TripAdvisor show «Reserve».

Expand-only per ADR-007: one nullable column, same type and length as its
sibling link `external_order_form`. No backfill, no index (read with the row).

Downgrade drops the column.

SECOND HEAD WARNING: MEH-4563's revision b3e7d1a9c524 (an open PR on 10/12)
also revises 5c7e9a1b3d24. Whichever of the two merges second re-points its
down_revision at the other, or `alembic heads` shows two heads.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d4b8e2f6a1c3"
down_revision: Union[str, None] = "5c7e9a1b3d24"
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
