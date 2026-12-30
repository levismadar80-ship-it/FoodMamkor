"""an alert that Meta refuses later goes to the browser

Revision ID: f7b2d9c4a6e1
Revises: e4c7a1f9b3d6
Create Date: 2026-12-30 18:45:00.000000+00:00

MEH-4467. Meta can take a WhatsApp alert and refuse it later, through the
webhook. outbound_messages.alert_log_id says which alert the message was, and
alert_log.push_fallback what the browser shows in its place.

Expand-only (ADR-007): two nullable columns with no default. No row is changed.
Downgrade drops them; a refusal is then only recorded, as before.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f7b2d9c4a6e1"
down_revision: Union[str, None] = "e4c7a1f9b3d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "alert_log", sa.Column("push_fallback", postgresql.JSONB(), nullable=True)
    )
    op.add_column(
        "outbound_messages",
        sa.Column("alert_log_id", postgresql.UUID(as_uuid=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("outbound_messages", "alert_log_id")
    op.drop_column("alert_log", "push_fallback")
