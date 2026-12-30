"""the ledger of alerts says which update an alert told about

Revision ID: b8d2f6a4c1e7
Revises: c5b9e3a7f2d8
Create Date: 2026-12-30 05:00:00.000000+00:00

MEH-4467. An owner is told how many people the alert of an update went to. With
no link from the alert to the update, two updates posted within an hour could
only be told apart by time, and showed the same number.

Expand-only (ADR-007): one nullable column with no default, no foreign key and
no index (the read goes through ix_alert_log_producer_id). No row is changed:
an older row names no update, and no number is shown from it.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b8d2f6a4c1e7"
down_revision: Union[str, None] = "c5b9e3a7f2d8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "alert_log",
        sa.Column("post_id", postgresql.UUID(as_uuid=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("alert_log", "post_id")
