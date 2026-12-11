"""producers.extra_hours: hours of an extra service (a self-service fridge)

Revision ID: b3e7d1a9c524
Revises: 5c7e9a1b3d24
Create Date: 2026-12-10 21:00:00.000000+00:00

MEH-4563 (Sapir 10/12, Google «More hours»): a business stays one place, and
a service it runs beside its opening hours (a 24/7 self-service fridge at a
nursery open Sun-Thu 08-16) gets an hours row of its own in the hours card.
Not a second location: that would add a map pin and a «קבעו כראשי» button.

Shape, validated in schemas._extra_hours_validator:
    [{"kind": "self_service", "always_open": true, "hours": null},
     {"kind": "...", "always_open": false,
      "hours": {"sunday": [{"open": "08:00", "close": "16:00"}], ...}}]
`hours` is the order_window day shape and reuses its validator. Each kind at
most once. NULL = feature unused.

Expand-only per ADR-007: one nullable JSONB column, no default, no backfill,
no index (read with the row, never filtered on). Downgrade drops the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "b3e7d1a9c524"
down_revision: Union[str, None] = "5c7e9a1b3d24"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column("extra_hours", postgresql.JSONB(), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_column("producers", "extra_hours")
