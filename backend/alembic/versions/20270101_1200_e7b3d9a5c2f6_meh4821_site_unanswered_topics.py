"""meh4821_site_unanswered_topics

Revision ID: e7b3d9a5c2f6
Revises: a9c3e5d7b1f4
Create Date: 2027-01-01 12:00:00.000000+00:00

MEH-4821: which topics the site chat could not answer about the site itself,
as a count per Israel month. No question text and no visitor.

Additive only (ADR-007 expand): one new table with a composite primary key
(month, topic). No existing table, column or row changes. Downgrade drops the
table.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e7b3d9a5c2f6"
down_revision: Union[str, None] = "a9c3e5d7b1f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "site_unanswered_topics_monthly"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("topic", sa.String(length=30), nullable=False),
        sa.Column("asked", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("month", "topic", name=f"pk_{TABLE}"),
    )


def downgrade() -> None:
    op.drop_table(TABLE)
