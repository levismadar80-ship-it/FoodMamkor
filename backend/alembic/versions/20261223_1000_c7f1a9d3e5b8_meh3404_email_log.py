"""email_log: one row per email the site sent

Revision ID: c7f1a9d3e5b8
Revises: b7e3d9c1a5f2
Create Date: 2026-12-23 10:00:00.000000+00:00

MEH-3404 (scope approved by Sapir, 23/12/2026): the admin screen that shows
what was sent, to whom, when and whether it arrived, with «שליחה חוזרת». Rows
are deleted after 30 days (services/retention_purge.py) and with the account.

Expand-only per ADR-007: a new table, nothing existing changes. No address,
subject or words of an email: a domain, a keyed fingerprint of the address and
the account and business ids. Whether it arrived stays in email_events, joined by Resend's id.

Downgrade drops the table; the log is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c7f1a9d3e5b8"
down_revision: Union[str, None] = "b7e3d9c1a5f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "email_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("kind", sa.String(length=40), nullable=False),
        sa.Column("outcome", sa.String(length=12), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("recipient_hash", sa.String(length=64), nullable=False),
        sa.Column("recipient_domain", sa.String(length=255), nullable=True),
        sa.Column("resend_email_id", sa.String(length=64), nullable=True),
        sa.Column("error", sa.String(length=80), nullable=True),
        sa.Column("resent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "outcome IN ('sent', 'redirected', 'failed')", name=op.f("ck_email_log_outcome")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_email_log_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_email_log")),
    )
    op.create_index("ix_email_log_created_at_id", "email_log", ["created_at", "id"])
    op.create_index("ix_email_log_user_id", "email_log", ["user_id"])
    op.create_index("ix_email_log_recipient_hash", "email_log", ["recipient_hash"])


def downgrade() -> None:
    op.drop_table("email_log")
