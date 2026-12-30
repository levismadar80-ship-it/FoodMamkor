"""what is written to us can be marked as answered

Revision ID: e4a7c1d9b526
Revises: b8d2f6a4c1e7
Create Date: 2026-12-29 23:00:00.000000+00:00

MEH-4467 (Sapir 29/12/2026: one admin screen, «פניות», with a «נענה» button).
contact_messages.source: which form it came from. NULL = a row from before the
screen, answered from the mailbox, so it is never listed as waiting.
contact_messages.producer_id: the business it is about; NULL after the business
is deleted, and for a plain message. Its index is the next revision
(CONCURRENTLY runs outside a transaction).
contact_messages.answered_at: when the admin marked it; NULL = still waiting.

Expand-only (ADR-007): three nullable columns with no default, a CHECK and a
foreign key that every stored row passes (all NULL). No row is changed.
Downgrade drops them; what was marked is forgotten, the messages stay.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e4a7c1d9b526"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "contact_messages"
CHECK = "ck_contact_messages_source"
FK = "fk_contact_messages_producer_id_producers"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(TABLE, sa.Column("source", sa.String(length=20), nullable=True))
    op.add_column(TABLE, sa.Column("producer_id", postgresql.UUID(), nullable=True))
    op.add_column(
        TABLE, sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_check_constraint(
        CHECK,
        TABLE,
        "source IN ('contact', 'wrong_info', 'review_report', 'new_link')",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE {TABLE} VALIDATE CONSTRAINT {CHECK}")
    op.create_foreign_key(
        FK,
        TABLE,
        "producers",
        ["producer_id"],
        ["id"],
        ondelete="SET NULL",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE {TABLE} VALIDATE CONSTRAINT {FK}")


def downgrade() -> None:
    op.drop_constraint(FK, TABLE, type_="foreignkey")
    op.drop_constraint(CHECK, TABLE, type_="check")
    op.drop_column(TABLE, "answered_at")
    op.drop_column(TABLE, "producer_id")
    op.drop_column(TABLE, "source")
