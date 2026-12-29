"""producers: the three old columns nothing reads any more leave the table

Revision ID: 8ec6d047f15a
Revises: c5b9e3a7f2d8
Create Date: 2026-12-29 09:00:00.000000+00:00

MEH-903, MEH-2273. Contract step (ADR-007) for `delivery_cities` (the cities
live in delivery_areas), `is_available_today` and `availability_status` (the
state is availability_state). The model stopped naming them in revision
3e34086fbb85, live since v1.5.52 (28/12/2026), so the server that still answers
while this runs does not notice. The CHECK delivery_nationwide_xor_cities reads
delivery_cities and goes with it.

Metadata only: the table is not rewritten, and the lock is held for a moment.

Downgrade puts back the columns and the CHECK with their database defaults, so
v1.5.52 and v1.5.53 run on it. It does not bring back the old values.
"""

# squawk-ok: ban-drop-column — no code names them since v1.5.52; way back: the R2 dump of the night before (scripts/backup_production_db.py)
# sapir-ok: https://claude.ai/code/project/chan_012An1cYf6zVpChkmTfa5HWa?thread=cmsg_012An1cYf6zVpChkmTfa5HWaKYdNSouPq9QvuAohagG1fc#cmsg_012An1cYf6zVpChkmTfa5HWaFq3x5TG4LTtu57bAKptHsB

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "8ec6d047f15a"
down_revision: Union[str, None] = "c5b9e3a7f2d8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CHECK = "delivery_nationwide_xor_cities"


def upgrade() -> None:
    op.drop_constraint(CHECK, "producers", type_="check")
    op.drop_column("producers", "delivery_cities")
    op.drop_column("producers", "is_available_today")
    op.drop_column("producers", "availability_status")


def downgrade() -> None:
    op.add_column(
        "producers", sa.Column("availability_status", sa.String(20), nullable=True)
    )
    op.add_column(
        "producers",
        sa.Column(
            "is_available_today", sa.Boolean(), nullable=False, server_default="false"
        ),
    )
    op.add_column(
        "producers",
        sa.Column(
            "delivery_cities",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default="{}",
        ),
    )
    op.create_check_constraint(
        CHECK,
        "producers",
        "NOT (delivery_nationwide AND array_length(delivery_cities, 1) > 0)",
    )
