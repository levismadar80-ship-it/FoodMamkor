"""meh3325 social posts: owner consent on producers + social_posts queue

Revision ID: 5c3e9a1d7b42
Revises: e1c7a3f9b5d2
Create Date: 2026-12-09 19:00:00.000000+00:00

MEH-3325 (chunk A of MEH-3324; Sapir 09/12/2026 «מאשרת»). A business that
agrees gets one post on Mehamakor's own Instagram and Facebook, at 12:00
Israel on the first free day from the day after its approval. This revision
only stores the consent and the queue; nothing writes either yet (chunks B
and C).

Expand-only per ADR-007:
- producers: two nullable columns (metadata-only on Postgres 11+) and one
  CHECK that pairs them. Every existing row has both NULL and passes, so the
  validation is one scan of a small table under the 5 s lock timeout.
- social_posts: a new table, with a partial unique index for one queued row
  per business and one for one queued or published post per Israel calendar
  day. producer_id is SET NULL on delete, so a published post stays findable
  for a takedown; consent_at copies the consent the post was made under.

No credentials table: the post is published by Metricool or Meta outside
this app, after Sapir's «כן».

downgrade() drops exactly what upgrade() adds; recorded consents are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "5c3e9a1d7b42"
down_revision: Union[str, None] = "e1c7a3f9b5d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column("social_consent_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "producers",
        sa.Column("social_consent_source", sa.String(length=20), nullable=True),
    )
    op.create_check_constraint(
        "producers_social_consent_check",
        "producers",
        "(social_consent_at IS NULL) = (social_consent_source IS NULL)"
        " AND (social_consent_source IS NULL OR social_consent_source IN"
        " ('register', 'claim', 'dashboard', 'whatsapp_admin'))",
    )
    op.create_table(
        "social_posts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'queued'"),
        ),
        sa.Column("scheduled_for", sa.DateTime(timezone=True), nullable=False),
        sa.Column("image_url", sa.String(length=500), nullable=False),
        sa.Column("caption", sa.Text(), nullable=False),
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("collaborator", sa.String(length=100), nullable=True),
        sa.Column("published_via", sa.String(length=20), nullable=True),
        sa.Column("external_post_id", sa.String(length=200), nullable=True),
        sa.Column("post_url", sa.String(length=500), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "status IN ('queued', 'published', 'cancelled', 'failed', 'skipped')",
            name="ck_social_posts_status",
        ),
        sa.CheckConstraint(
            "published_via IS NULL OR published_via IN ('metricool', 'meta')",
            name="ck_social_posts_channel",
        ),
        sa.CheckConstraint(
            "(status = 'published') = (published_at IS NOT NULL)"
            " AND (published_at IS NULL) = (published_via IS NULL)",
            name="ck_social_posts_published",
        ),
        sa.CheckConstraint(
            "status <> 'failed' OR error IS NOT NULL",
            name="ck_social_posts_failed_error",
        ),
    )
    op.create_index(
        "uq_social_posts_one_queued",
        "social_posts",
        ["producer_id"],
        unique=True,
        postgresql_where=sa.text("status = 'queued'"),
    )
    op.create_index(
        "uq_social_posts_one_per_day",
        "social_posts",
        [sa.text("((scheduled_for AT TIME ZONE 'Asia/Jerusalem')::date)")],
        unique=True,
        postgresql_where=sa.text("status IN ('queued', 'published')"),
    )
    op.create_index("ix_social_posts_producer_id", "social_posts", ["producer_id"])


def downgrade() -> None:
    op.drop_index("ix_social_posts_producer_id", table_name="social_posts")
    op.drop_index("uq_social_posts_one_per_day", table_name="social_posts")
    op.drop_index("uq_social_posts_one_queued", table_name="social_posts")
    op.drop_table("social_posts")
    op.drop_constraint("producers_social_consent_check", "producers", type_="check")
    op.drop_column("producers", "social_consent_source")
    op.drop_column("producers", "social_consent_at")
