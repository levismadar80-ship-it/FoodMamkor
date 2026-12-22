"""producers.order_lead_days: how many days ahead customers order

Revision ID: a7c3e9d1f5b8
Revises: d4b7e1c93a58
Create Date: 2026-12-22 12:00:00.000000+00:00

MEH-4145 (Sapir approved the task and its decisions, 22/12/2026):
«מזמינים לפחות 3 ימים מראש» on the business page, also for a business that takes
its orders on WhatsApp.

Expand-only per ADR-007: one nullable column (NULL = not stated, every
existing row) and a CHECK that every existing row passes (NULL passes a CHECK).

Downgrade drops the column; what businesses stated is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7c3e9d1f5b8"
down_revision: Union[str, None] = "d4b7e1c93a58"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261206_1800_c4e8a2f6b1d9_meh4367_kashrut_dairy.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers", sa.Column("order_lead_days", sa.SmallInteger(), nullable=True)
    )
    op.create_check_constraint(
        "producers_order_lead_days_check",
        "producers",
        "order_lead_days BETWEEN 1 AND 30",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint("producers_order_lead_days_check", "producers", type_="check")
    op.drop_column("producers", "order_lead_days")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
