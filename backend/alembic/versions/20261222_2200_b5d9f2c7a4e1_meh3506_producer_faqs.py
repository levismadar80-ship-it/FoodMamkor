"""meh3506_producer_faqs

Revision ID: b5d9f2c7a4e1
Revises: 7c3e9a1d5b20
Create Date: 2026-12-22 22:00:00.000000+00:00

MEH-3506 (Sapir 22/12): up to 10 questions and answers a business writes, shown
on its page and given to the site chat.

Additive only (ADR-007 expand): one new table, `producer_faqs`: question (1-120
characters, CHECK), answer (1-500, CHECK), created_at / updated_at (timestamptz).
FK to producers with ON DELETE CASCADE: an answer never outlives its business.
One index on producer_id, for the page, the chat and the cap. No existing table,
column or row changes. Downgrade drops the table.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "b5d9f2c7a4e1"
down_revision: Union[str, None] = "7c3e9a1d5b20"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "producer_faqs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
        # Names from Base.metadata's naming convention (MEH-4443).
        sa.PrimaryKeyConstraint("id", name="pk_producer_faqs"),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name="fk_producer_faqs_producer_id_producers",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "char_length(question) BETWEEN 1 AND 120",
            name="producer_faqs_question_length_check",
        ),
        sa.CheckConstraint(
            "char_length(answer) BETWEEN 1 AND 500",
            name="producer_faqs_answer_length_check",
        ),
    )
    # A new, empty table: a plain CREATE INDEX holds its lock for no time.
    op.create_index("ix_producer_faqs_producer_id", "producer_faqs", ["producer_id"])


def downgrade() -> None:
    op.drop_index("ix_producer_faqs_producer_id", table_name="producer_faqs")
    op.drop_table("producer_faqs")
