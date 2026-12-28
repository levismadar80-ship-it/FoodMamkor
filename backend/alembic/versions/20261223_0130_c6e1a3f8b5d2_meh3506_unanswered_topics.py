"""meh3506_unanswered_topics

Revision ID: c6e1a3f8b5d2
Revises: b5d9f2c7a4e1
Create Date: 2026-12-23 01:30:00.000000+00:00

MEH-3506, stage B: which topics the site chat could not answer for a business,
as a count per Israel month. No question text and no visitor.

Additive only (ADR-007 expand): one new table with a composite primary key
(producer_id, month, topic), like producer_search_terms_monthly. FK to
producers with ON DELETE CASCADE. No existing table, column or row changes.
Downgrade drops the table.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c6e1a3f8b5d2"
down_revision: Union[str, None] = "b5d9f2c7a4e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "producer_unanswered_topics_monthly"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("topic", sa.String(length=30), nullable=False),
        sa.Column("asked", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
        sa.PrimaryKeyConstraint("producer_id", "month", "topic", name=f"pk_{TABLE}"),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=f"fk_{TABLE}_producer_id_producers",
            ondelete="CASCADE",
        ),
    )


def downgrade() -> None:
    op.drop_table(TABLE)
