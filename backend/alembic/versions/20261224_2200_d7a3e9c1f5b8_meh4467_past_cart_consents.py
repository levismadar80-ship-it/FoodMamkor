"""earlier consents to advertising email are kept as proof

Revision ID: d7a3e9c1f5b8
Revises: a6d2f8b4c1e7
Create Date: 2026-12-24 22:00:00.000000+00:00

MEH-4467. cart_reminder_consents holds one row per account, and agreeing again
writes over its time and wording. An advertising email needs a consent that can
be shown afterwards (s. 30A), so the row that stood behind a reminder already
sent is copied here before it is written over. newsletter_subscribers has the
same need once per row: a subscriber who agreed to «updates» can now agree to
advertising, and two new columns keep the first time and wording.

Expand-only (ADR-007): one new, empty table and two nullable columns; nothing
existing changes. Rows go with the account (ON DELETE CASCADE). Downgrade drops
both and with them the record of the earlier consents.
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
        *(
            sa.Column(
                name,
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            )
            for name in ("created_at", "updated_at")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_cart_reminder_past_consents_user_id_users",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_cart_reminder_past_consents"),
    )
    op.create_index("ix_cart_reminder_past_consents_user_id", TABLE, ["user_id"])
    op.add_column(
        "newsletter_subscribers",
        sa.Column("earlier_consented_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "newsletter_subscribers",
        sa.Column("earlier_consent_version", sa.String(length=40), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("newsletter_subscribers", "earlier_consent_version")
    op.drop_column("newsletter_subscribers", "earlier_consented_at")
    op.drop_index("ix_cart_reminder_past_consents_user_id", table_name=TABLE)
    op.drop_table(TABLE)
