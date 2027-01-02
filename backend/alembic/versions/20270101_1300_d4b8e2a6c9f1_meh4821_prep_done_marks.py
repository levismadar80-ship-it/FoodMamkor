"""meh4821_prep_done_marks

Revision ID: d4b8e2a6c9f1
Revises: e7b3d9a5c2f6
Create Date: 2027-01-01 13:00:00.000000+00:00

MEH-4821. Additive only: one new table, prep_done_marks: which lines of «מה
להכין» the business marked as ready, and how many. No customer details.
Expand-only per ADR-007. Downgrade drops the table.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d4b8e2a6c9f1"
down_revision: Union[str, None] = "e7b3d9a5c2f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "prep_done_marks"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("line_key", sa.CHAR(length=64), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.PrimaryKeyConstraint("id", name=f"pk_{TABLE}"),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=f"fk_{TABLE}_producer_id_producers",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("producer_id", "day", "line_key", name=f"uq_{TABLE}_line"),
        sa.CheckConstraint("qty >= 1", name=f"ck_{TABLE}_qty"),
    )


def downgrade() -> None:
    op.drop_table(TABLE)
