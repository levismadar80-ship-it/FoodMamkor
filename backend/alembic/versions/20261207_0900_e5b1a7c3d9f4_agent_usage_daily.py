"""agent_usage_daily: how often AI assistants call the MCP servers

Revision ID: e5b1a7c3d9f4
Revises: 46f93af4b4ae
Create Date: 2026-12-07 09:00:00.000000+00:00

Refs MEH-2109 (Sapir chose «טבלה חדשה + מסך במנהל», 07/12/2026). One count
per Israel day × MCP server × client family or tool, shown on the admin
analytics page, so we know whether assistants use the site before building
more for them.

Expand-only per ADR-007: a new table, nothing existing changes. Counts only,
no per-request or per-person data.

Downgrade drops the table; the counts are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5b1a7c3d9f4"
down_revision: Union[str, None] = "46f93af4b4ae"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "agent_usage_daily",
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("server", sa.String(length=40), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("calls", sa.Integer(), server_default="0", nullable=False),
        sa.PrimaryKeyConstraint("day", "server", "kind", "name"),
    )


def downgrade() -> None:
    op.drop_table("agent_usage_daily")
