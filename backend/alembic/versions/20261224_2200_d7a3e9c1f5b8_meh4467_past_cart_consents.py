"""cart_reminder_past_consents: the consent behind a reminder already sent

Revision ID: d7a3e9c1f5b8
Revises: a6d2f8b4c1e7
Create Date: 2026-12-24 22:00:00.000000+00:00

MEH-4467. cart_reminder_consents holds one row per account, and agreeing again
writes over its time and wording. An advertising email needs a consent that can
be shown afterwards (s. 30A), so the row that stood behind a reminder already
sent is copied here before it is written over.

Expand-only (ADR-007): one new, empty table; nothing existing changes. Rows go
with the account (ON DELETE CASCADE). Downgrade drops the table and with it the
record of the earlier consents.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d7a3e9c1f5b8"
down_revision: Union[str, None] = "a6d2f8b4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "cart_reminder_past_consents"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("consent_version", sa.String(length=40), nullable=False),
        sa.Column("given_at", sa.DateTime(), nullable=False),
        sa.Column("ended_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_cart_reminder_past_consents_user_id_users",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_cart_reminder_past_consents"),
    )
    op.create_index("ix_cart_reminder_past_consents_user_id", TABLE, ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_cart_reminder_past_consents_user_id", table_name=TABLE)
    op.drop_table(TABLE)
