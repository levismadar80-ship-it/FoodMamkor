"""saved_carts + cart_reminder_consents: the server copy of a signed-in buyer's cart

Revision ID: e2c9a7f4b1d6
Revises: 7e2b4d6a9c13
Create Date: 2026-12-14 09:00:00.000000+00:00

Refs MEH-4069 (Sapir 14/12/2026, «מאשרת לעשות הכל בנוסף»): a buyer who is
signed in and agreed to it gets one email about a cart she left at a
business. The cart lived only in the browser, so the server keeps a copy of
it (saved_carts) and the proof of her consent (cart_reminder_consents).

Expand-only per ADR-007: two new tables, nothing existing changes. Rows go
with their account or business (ON DELETE CASCADE). Downgrade drops both
tables; the server copies and the consents are lost (the browser copies are
not touched).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e2c9a7f4b1d6"
down_revision: Union[str, None] = "7e2b4d6a9c13"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "saved_carts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("picks", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("reminded_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_saved_carts_user_id_users",
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            ondelete="CASCADE",
            name="fk_saved_carts_producer_id_producers",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_saved_carts"),
        sa.UniqueConstraint(
            "user_id", "producer_id", name="uq_saved_carts_user_producer"
        ),
    )
    op.create_index("ix_saved_carts_producer_id", "saved_carts", ["producer_id"])
    op.create_index("ix_saved_carts_updated_at", "saved_carts", ["updated_at"])
    op.create_table(
        "cart_reminder_consents",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("consent_version", sa.String(length=40), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("last_reminded_at", sa.DateTime(), nullable=True),
        sa.Column("withdrawn_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_cart_reminder_consents_user_id_users",
        ),
        sa.PrimaryKeyConstraint("user_id", name="pk_cart_reminder_consents"),
    )


def downgrade() -> None:
    op.drop_table("cart_reminder_consents")
    op.drop_index("ix_saved_carts_updated_at", table_name="saved_carts")
    op.drop_index("ix_saved_carts_producer_id", table_name="saved_carts")
    op.drop_table("saved_carts")
