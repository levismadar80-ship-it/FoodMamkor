"""producers.tiktok: the business's TikTok page

Revision ID: a5c7e1d9b3f4
Revises: e8d4b2a6f0c3
Create Date: 2026-12-23 09:30:00.000000+00:00

MEH-4564 follow-up (Sapir 23/12: «אפשר להוסיף קישור לטיקטוק גם עכשיו»): a
contact link beside Instagram and Facebook.

Expand-only per ADR-007: one nullable column, same type and length as its
sibling `facebook`. No backfill, no index (read with the row).

Downgrade drops the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a5c7e1d9b3f4"
down_revision: Union[str, None] = "e8d4b2a6f0c3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261210_2300_d4b8e2f6a1c3_meh4564_producer_reservation_url.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column("tiktok", sa.String(length=200), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_column("producers", "tiktok")
