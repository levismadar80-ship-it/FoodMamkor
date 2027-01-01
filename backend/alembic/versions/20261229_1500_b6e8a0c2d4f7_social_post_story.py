"""The story that goes up with a brand post

Revision ID: b6e8a0c2d4f7
Revises: c9e4a7d2f6b1
Create Date: 2026-12-29 15:00:00.000000+00:00

MEH-4467 (Sapir 29/12/2026: «אז תוסיף»). A brand post she approves also goes
up as an Instagram story that tags the business.

- social_posts.story_image_url: the 9:16 image saved with her approval.
- social_posts.story_published_at: when Instagram confirmed the story.

Expand-only per ADR-007: two nullable columns, no backfill. A post approved
before this has no story image, so it goes up as before, with no story.

downgrade() drops exactly what upgrade() adds; which stories went up is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b6e8a0c2d4f7"
down_revision: Union[str, None] = "c9e4a7d2f6b1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "social_posts", sa.Column("story_image_url", sa.String(500), nullable=True)
    )
    op.add_column(
        "social_posts",
        sa.Column("story_published_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("social_posts", "story_published_at")
    op.drop_column("social_posts", "story_image_url")
