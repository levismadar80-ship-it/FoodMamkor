"""ai_visibility_runs: how 10 test businesses appear in Gemini and Claude answers

Revision ID: d5b9f3c7e2a1
Revises: 153934643da5
Create Date: 2026-12-14 18:00:00.000000+00:00

AI-visibility test (Sapir, 13/12/2026: «לפתוח»): for a business, the customer
questions asked, what Gemini and Claude answered about it, and the API call
counts the hard monthly limits read. Shown only on the owner's insights page.

Expand-only per ADR-007: a new table, nothing existing changes. Rows go with
their business (ON DELETE CASCADE). Downgrade drops the table.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d5b9f3c7e2a1"
down_revision: Union[str, None] = "153934643da5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "ai_visibility_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("questions", postgresql.JSONB(), nullable=False),
        sa.Column("results", postgresql.JSONB(), nullable=False),
        sa.Column("summary", postgresql.JSONB(), nullable=True),
        sa.Column("gemini_calls", sa.Integer(), server_default="0", nullable=False),
        sa.Column("claude_calls", sa.Integer(), server_default="0", nullable=False),
        sa.Column("error", sa.String(length=300), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            ondelete="CASCADE",
            name="fk_ai_visibility_runs_producer_id_producers",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_ai_visibility_runs"),
    )
    op.create_index(
        "ix_ai_visibility_runs_producer_id", "ai_visibility_runs", ["producer_id"]
    )
    op.create_index(
        "ix_ai_visibility_runs_created_at", "ai_visibility_runs", ["created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_ai_visibility_runs_created_at", table_name="ai_visibility_runs")
    op.drop_index("ix_ai_visibility_runs_producer_id", table_name="ai_visibility_runs")
    op.drop_table("ai_visibility_runs")
