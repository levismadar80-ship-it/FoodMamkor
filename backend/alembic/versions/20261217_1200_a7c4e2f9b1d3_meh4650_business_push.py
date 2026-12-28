"""meh4650_business_push

Revision ID: a7c4e2f9b1d3
Revises: b3e7d1a9c5f2
Create Date: 2026-12-17 12:00:00.000000+00:00

MEH-4650: a business's owner or order staff hears a new order as a Web Push
on her phone or computer. One row per browser that turned it on.

Additive only (ADR-007 expand): a new, empty table
`business_push_subscriptions` (producer_id and user_id FKs, both ON DELETE
CASCADE and indexed; endpoint unique; the browser's subscription JSON;
created_at / updated_at). No existing table, column or constraint changes,
so the code running during the deploy overlap never meets it.

Downgrade drops the table: the browsers lose the setting and the owner turns
it on again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "a7c4e2f9b1d3"
down_revision: Union[str, None] = "b3e7d1a9c5f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "business_push_subscriptions"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "producers.id",
                ondelete="CASCADE",
                name="fk_business_push_subscriptions_producer_id_producers",
            ),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "users.id",
                ondelete="CASCADE",
                name="fk_business_push_subscriptions_user_id_users",
            ),
            nullable=False,
        ),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("subscription", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        # MEH-4443: the names the models' naming convention gives.
        sa.PrimaryKeyConstraint("id", name="pk_business_push_subscriptions"),
        sa.UniqueConstraint("endpoint", name="uq_business_push_subscriptions_endpoint"),
    )
    # A new, empty table: a plain CREATE INDEX holds its lock for no time.
    op.create_index(
        "ix_business_push_subscriptions_producer_id", TABLE, ["producer_id"]
    )
    op.create_index("ix_business_push_subscriptions_user_id", TABLE, ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_business_push_subscriptions_user_id", table_name=TABLE)
    op.drop_index("ix_business_push_subscriptions_producer_id", table_name=TABLE)
    op.drop_table(TABLE)
