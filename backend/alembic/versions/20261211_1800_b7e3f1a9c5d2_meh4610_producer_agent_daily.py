"""producer_agent_daily: how often AI assistants showed or opened a business

Revision ID: b7e3f1a9c5d2
Revises: f3a8c5e1d7b9
Create Date: 2026-12-11 18:00:00.000000+00:00

MEH-4610 (Topaz chose «כל השלושה», 11/12/2026): the owner's insights page
shows «עוזרי AI הציגו אתכם», how often an AI assistant showed the business
in the MCP search results and how often it opened its card. One count per
Israel day × business × kind (shown | opened) × assistant family.

Expand-only per ADR-007: a new table, nothing existing changes. Counts only,
no search text and no per-request or per-person data. Rows go with their
business (ON DELETE CASCADE).

Downgrade drops the table; the counts are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "b7e3f1a9c5d2"
down_revision: Union[str, None] = "f3a8c5e1d7b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "producer_agent_daily",
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column("family", sa.String(length=20), nullable=False),
        sa.Column("calls", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["producer_id"], ["producers.id"], ondelete="CASCADE"),
        # Business first: the owner's card reads one business's recent days.
        sa.PrimaryKeyConstraint("producer_id", "day", "kind", "family"),
    )


def downgrade() -> None:
    op.drop_table("producer_agent_daily")
