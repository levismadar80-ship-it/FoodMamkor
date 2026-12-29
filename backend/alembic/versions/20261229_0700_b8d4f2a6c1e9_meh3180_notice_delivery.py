"""billing_notices and billing_statements: did the email arrive

Revision ID: b8d4f2a6c1e9
Revises: c5b9e3a7f2d8
Create Date: 2026-12-29 07:00:00.000000+00:00

MEH-3180: nobody is charged without a written notice, and a notice whose email
bounced looked exactly like one that arrived.

- billing_notices.resend_email_id: Resend's id of the email, the join to
  email_events. NULL on a notice sent before this column.
- billing_notices.undelivered_at: when Resend reported that it did not arrive,
  copied from email_events, which is deleted after 30 days.
- billing_notices.bounces: how many times it came back. 0 on every row.
- The same three on billing_statements, for the monthly summary.

Expand-only per ADR-007: nullable columns, and one with a constant default,
which Postgres adds without rewriting the table. No backfill.
downgrade() drops exactly these.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b8d4f2a6c1e9"
down_revision: Union[str, None] = "c5b9e3a7f2d8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


TABLES = ("billing_notices", "billing_statements")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(table, sa.Column("resend_email_id", sa.String(64), nullable=True))
        op.add_column(
            table,
            sa.Column("undelivered_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.add_column(
            table,
            sa.Column("bounces", sa.Integer(), nullable=False, server_default="0"),
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_column(table, "bounces")
        op.drop_column(table, "undelivered_at")
        op.drop_column(table, "resend_email_id")
