"""holiday campaigns

Revision ID: f2a6c8e0b4d7
Revises: c7e1a9d3f5b2
Create Date: 2026-12-04 09:00:00.000000+00:00

Holiday campaigns, part C (MEH-4210, Sapir 03/12/2026): one email before a
holiday to newsletter subscribers whose consent is recorded. A row is a draft
until an admin approves it; the hourly job sends approved rows whose time has
come. Nothing is sent by this revision.

Expand-only per ADR-007: one new table. Old code never names it. Downgrade
drops it, and with it the record of which campaigns went out.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "f2a6c8e0b4d7"
down_revision: Union[str, None] = "c7e1a9d3f5b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "holiday_campaigns",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("holiday_key", sa.String(30), nullable=False),
        sa.Column("subject", sa.String(120), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("cta_path", sa.String(200), nullable=False),
        sa.Column("send_at", sa.DateTime(), nullable=False),
        sa.Column(
            "status", sa.String(12), nullable=False, server_default=sa.text("'draft'")
        ),
        sa.Column("approved_at", sa.DateTime(), nullable=True),
        sa.Column(
            "approved_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("recipients_count", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "status IN ('draft', 'approved', 'sending', 'sent', 'cancelled')",
            name="ck_holiday_campaigns_status",
        ),
    )


def downgrade() -> None:
    op.drop_table("holiday_campaigns")
