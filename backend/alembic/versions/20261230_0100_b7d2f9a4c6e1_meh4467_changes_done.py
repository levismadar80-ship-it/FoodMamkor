"""a business that was asked for changes: when she said done, when she was reminded

Revision ID: b7d2f9a4c6e1
Revises: c5b9e3a7f2d8
Create Date: 2026-12-30 01:00:00.000000+00:00

MEH-4467. `requested_changes` said what the admin asked for, and nothing said
whether the owner had answered, so the morning digest told the admin that the
business waits for her while it waited for the owner, and no reminder could stop.

Expand-only (ADR-007): two nullable columns with no default. NULL reads as «not
answered» and «not reminded», which is all that is known of the stored rows. No
row is changed. Downgrade drops both.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b7d2f9a4c6e1"
down_revision: Union[str, None] = "c5b9e3a7f2d8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = ("changes_done_at", "changes_reminder_sent_at")


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for column in COLUMNS:
        op.add_column(
            "producers",
            sa.Column(column, sa.DateTime(timezone=True), nullable=True),
        )


def downgrade() -> None:
    for column in reversed(COLUMNS):
        op.drop_column("producers", column)
