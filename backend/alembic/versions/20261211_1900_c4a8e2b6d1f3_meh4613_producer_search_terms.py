"""producer_search_terms_monthly: what people searched before they found a business

Revision ID: c4a8e2b6d1f3
Revises: b7e3f1a9c5d2
Create Date: 2026-12-11 19:00:00.000000+00:00

MEH-4613 (Topaz chose «כל השלושה» and «משפך לכל מילת חיפוש», 11/12/2026):
the owner's insights page shows the terms people searched on the site when
the business came up, and for each term how many opened the business and
how many then contacted it. One row per business × Israel month × term.

Expand-only per ADR-007: a new table, nothing existing changes. Counts per
normalized term only (no digits, «@» or «/», at most 60 characters), no
per-request or per-person data. Rows go with their business (ON DELETE
CASCADE).

Downgrade drops the table; the counts are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c4a8e2b6d1f3"
down_revision: Union[str, None] = "b7e3f1a9c5d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "producer_search_terms_monthly",
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("term", sa.String(length=60), nullable=False),
        sa.Column("shown", sa.Integer(), server_default="0", nullable=False),
        sa.Column("clicked", sa.Integer(), server_default="0", nullable=False),
        sa.Column("contacted", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["producer_id"], ["producers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("producer_id", "month", "term"),
    )


def downgrade() -> None:
    op.drop_table("producer_search_terms_monthly")
