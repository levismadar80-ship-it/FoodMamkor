"""one marketing WhatsApp a day to a phone, and the alerts that wait

Revision ID: a9c3e5d7b1f4
Revises: f7b2d9c4a6e1
Create Date: 2027-01-01 06:10:00.000000+00:00

MEH-4467. Every WhatsApp of the site comes from one number, so a customer who
follows many businesses could get one from each of them on the same day.
marketing_whatsapp_days holds the day a phone already got one;
waiting_alerts holds the alerts that wait for the next morning.

Expand-only (ADR-007): two new tables, no row is changed. Downgrade drops
them, and with them the alerts that were waiting.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "a9c3e5d7b1f4"
down_revision: Union[str, None] = "f7b2d9c4a6e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _stamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=True,
            server_default=sa.text("now()"),
        ),
    ]


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "marketing_whatsapp_days",
        sa.Column("phone_hash", sa.CHAR(length=64), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(length=40), nullable=False),
        *_stamps(),
        sa.PrimaryKeyConstraint("phone_hash", "day", name="pk_marketing_whatsapp_days"),
    )
    uuid_type = postgresql.UUID(as_uuid=True)
    op.create_table(
        "waiting_alerts",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("producer_id", uuid_type, nullable=False),
        sa.Column("post_id", uuid_type, nullable=True),
        sa.Column("alert_type", sa.String(length=40), nullable=False),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        *_stamps(),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_waiting_alerts_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name="fk_waiting_alerts_producer_id_producers",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["producer_posts.id"],
            name="fk_waiting_alerts_post_id_producer_posts",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_waiting_alerts"),
        sa.UniqueConstraint(
            "user_id", "producer_id", name="uq_waiting_alerts_user_producer"
        ),
    )
    op.create_index("ix_waiting_alerts_producer_id", "waiting_alerts", ["producer_id"])
    op.create_index("ix_waiting_alerts_post_id", "waiting_alerts", ["post_id"])


def downgrade() -> None:
    op.drop_table("waiting_alerts")
    op.drop_table("marketing_whatsapp_days")
