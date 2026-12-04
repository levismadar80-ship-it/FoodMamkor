"""oauth_grants — a business owner's connection of an AI app (owner MCP)

Revision ID: e5b8d2f4a6c1
Revises: c7e3a9d1f5b2
Create Date: 2026-12-03 20:00:00.000000+00:00

Owner MCP chunk A (Sapir 03/12/2026, refs MEH-2109): a business owner connects
Claude or ChatGPT to her page through OAuth 2.1. One row per connection; the
code and tokens are stored as SHA-256 only (the share_links pattern).

Expand-only per ADR-007: one new table that no old code reads. Both FKs
CASCADE: a deleted account or business ends its connections with it.

Downgrade drops the table; every connected AI app must connect again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e5b8d2f4a6c1"
down_revision: Union[str, None] = "c7e3a9d1f5b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "oauth_grants",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("client_id", sa.String(length=1024), nullable=False),
        sa.Column("client_name", sa.String(length=200), nullable=False),
        sa.Column("scope", sa.String(length=200), nullable=False),
        sa.Column("token_version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(), nullable=True),
        sa.Column("code_hash", sa.String(length=64), nullable=True),
        sa.Column("code_expires_at", sa.DateTime(), nullable=True),
        sa.Column("code_used_at", sa.DateTime(), nullable=True),
        sa.Column("code_challenge", sa.String(length=128), nullable=True),
        sa.Column("redirect_uri", sa.String(length=512), nullable=False),
        sa.Column("access_token_hash", sa.String(length=64), nullable=True),
        sa.Column("access_expires_at", sa.DateTime(), nullable=True),
        sa.Column("refresh_token_hash", sa.String(length=64), nullable=True),
        sa.Column("refresh_expires_at", sa.DateTime(), nullable=True),
        sa.Column("previous_refresh_hash", sa.String(length=64), nullable=True),
        sa.Column("refreshed_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["producer_id"], ["producers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code_hash"),
        sa.UniqueConstraint("access_token_hash"),
        sa.UniqueConstraint("refresh_token_hash"),
    )
    op.create_index("ix_oauth_grants_producer_id", "oauth_grants", ["producer_id"])
    op.create_index("ix_oauth_grants_user_id", "oauth_grants", ["user_id"])
    op.create_index(
        op.f("ix_oauth_grants_previous_refresh_hash"),
        "oauth_grants",
        ["previous_refresh_hash"],
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_oauth_grants_previous_refresh_hash"), table_name="oauth_grants"
    )
    op.drop_index("ix_oauth_grants_user_id", table_name="oauth_grants")
    op.drop_index("ix_oauth_grants_producer_id", table_name="oauth_grants")
    op.drop_table("oauth_grants")
