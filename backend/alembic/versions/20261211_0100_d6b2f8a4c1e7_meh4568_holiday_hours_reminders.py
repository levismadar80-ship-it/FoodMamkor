"""holiday_hours_reminders: the pre-holiday hours reminder, once per season

Revision ID: d6b2f8a4c1e7
Revises: a8d4e2c6f1b3
Create Date: 2026-12-11 01:00:00.000000+00:00

MEH-4568. About ten days before a holiday season (Tishrei, Pesach, Shavuot)
an owner whose holiday days are not set yet gets one email. This table holds,
per business, the season last asked about (the claim that keeps it to one
email per season, even with two runs at once) and the owner's «no more
reminders».

Its own table rather than producers columns: models.py is at its size
baseline. Expand-only per ADR-007: a new table, nothing existing changes.
Downgrade drops it.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "d6b2f8a4c1e7"
down_revision: Union[str, None] = "a8d4e2c6f1b3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "holiday_hours_reminders",
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("season", sa.String(length=20), nullable=True),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("opted_out_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_table("holiday_hours_reminders")
