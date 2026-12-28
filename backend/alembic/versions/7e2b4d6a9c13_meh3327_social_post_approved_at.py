"""meh3327 social posts: approved_at — Sapir's approval, then the site publishes

Revision ID: 7e2b4d6a9c13
Revises: d5b9f3c7e2a1
Create Date: 2026-12-16 12:00:00.000000+00:00

MEH-3327 (Sapir 16/12/2026: «כמו הגדולים: כפתור אישור ו-Meta», then «GO»).
A queued post now waits for one tap on /admin/social-posts; the site itself
publishes an approved post at its 12:00 slot through the Meta Graph API.

Expand-only per ADR-007: two nullable columns, metadata-only on Postgres
11+, no backfill (every existing queued row is simply not approved yet).
publish_started_at is the publisher's claim, committed before it calls Meta,
so a crash mid-send never sends a post twice. No CHECK:
an approval on a row that later left «queued» is history, not an error.

downgrade() drops exactly what upgrade() adds; recorded approvals are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "7e2b4d6a9c13"
down_revision: Union[str, None] = "d5b9f3c7e2a1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "social_posts",
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "social_posts",
        sa.Column("publish_started_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("social_posts", "publish_started_at")
    op.drop_column("social_posts", "approved_at")
