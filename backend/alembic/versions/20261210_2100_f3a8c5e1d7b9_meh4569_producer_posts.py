"""meh4569_producer_posts

Revision ID: f3a8c5e1d7b9
Revises: c3e5a7b9d1f2
Create Date: 2026-12-10 21:00:00.000000+00:00

MEH-4569 (Sapir 10/12 «כן, כל ארבעת השלבים»): updates a business writes on
its own page, like Google Business Profile posts.

Additive only (ADR-007 expand):

  - new table `producer_posts`: body (1–300 characters, CHECK), one optional
    image URL, expires_at (naive UTC), created_at / updated_at. FK to
    producers with ON DELETE CASCADE: a post never outlives its business.
    Indexes: (producer_id, expires_at) for the page read and the cap,
    expires_at for the retention purge.
  - `favorite_alerts.notify_new_post` BOOLEAN NOT NULL DEFAULT true: the 7th
    alert-type preference. Adding a NOT NULL column with a constant default
    is a metadata-only change on Postgres 11+ (no table rewrite), and the
    default opts every existing follower in, like notify_new_rescue did —
    except a row with every other type off, which one UPDATE sets to false
    (one pass over favorite_alerts, a small table).

No existing column or constraint changes. Downgrade drops both.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "f3a8c5e1d7b9"
# Single head on staging at rebase (11/12): 654539e3d1c9 (MEH-4423).
# Train 11 (MEH-3200): re-pointed onto train 10s chain head c3e5a7b9d1f2.
down_revision: Union[str, None] = "c3e5a7b9d1f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Run by upgrade(); tests/test_meh4569_producer_posts.py runs this same string.
QUIET_FOLLOWERS_SQL = (
    "UPDATE favorite_alerts SET notify_new_post = false"
    " WHERE notify_new_product IS NOT TRUE"
    " AND notify_new_event IS NOT TRUE"
    " AND notify_delivery_area IS NOT TRUE"
    " AND notify_new_recipe IS NOT TRUE"
    " AND notify_new_group_buy IS FALSE"
    " AND notify_new_rescue IS FALSE"
)


def upgrade() -> None:
    op.create_table(
        "producer_posts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("image_url", sa.Text(), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")
        ),
        sa.Column(
            "updated_at", sa.DateTime(), nullable=False, server_default=sa.text("now()")
        ),
        sa.CheckConstraint(
            "char_length(body) BETWEEN 1 AND 300",
            name="producer_posts_body_length_check",
        ),
    )
    # A new, empty table: a plain CREATE INDEX holds its lock for no time.
    op.create_index(
        "ix_producer_posts_producer_id_expires_at",
        "producer_posts",
        ["producer_id", "expires_at"],
    )
    op.create_index("ix_producer_posts_expires_at", "producer_posts", ["expires_at"])
    op.add_column(
        "favorite_alerts",
        sa.Column(
            "notify_new_post",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    # A follower who had turned every alert type off chose quiet: the default
    # above must not opt them back in. Each column is read the way the code
    # reads it (routers/alerts.py): the older four fire only on TRUE, the
    # group-buy and rescue columns read NULL as ON.
    op.execute(sa.text(QUIET_FOLLOWERS_SQL))


def downgrade() -> None:
    op.drop_column("favorite_alerts", "notify_new_post")
    op.drop_index("ix_producer_posts_expires_at", table_name="producer_posts")
    op.drop_index(
        "ix_producer_posts_producer_id_expires_at", table_name="producer_posts"
    )
    op.drop_table("producer_posts")
