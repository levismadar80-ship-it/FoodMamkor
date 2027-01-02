"""an alert that Meta refuses later goes to the browser

Revision ID: f7b2d9c4a6e1
Revises: c8d2f5a9e1b4
Create Date: 2027-01-01 06:00:00.000000+00:00

MEH-4467. Meta can take a WhatsApp alert and refuse it later, through the
webhook. outbound_messages.alert_log_id says which alert the message was, and
alert_log.push_fallback what the browser shows in its place.
producer_posts.alert_told_nobody is TRUE when it is certain that nobody got an
update's alert.

Expand-only (ADR-007): two nullable columns with no default, and one flag
that defaults to false. No row is rewritten.
Downgrade drops them; a refusal is then only recorded, as before.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f7b2d9c4a6e1"
down_revision: Union[str, None] = "c8d2f5a9e1b4"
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
    op.add_column(
        "producer_posts",
        sa.Column(
            "alert_told_nobody",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )


def downgrade() -> None:
    op.drop_column("producer_posts", "alert_told_nobody")
    op.drop_column("outbound_messages", "alert_log_id")
    op.drop_column("alert_log", "push_fallback")
