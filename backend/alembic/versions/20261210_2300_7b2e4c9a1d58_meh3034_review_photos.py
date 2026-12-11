"""review_photos: up to 3 photos on a customer review

Revision ID: 7b2e4c9a1d58
Revises: a4d8f2c6e913
Create Date: 2026-12-10 23:00:00.000000+00:00

MEH-3034 (Sapir 10/12, «מאשרת» on the Google Business Profile adoption
list): a customer may attach up to 3 photos to a review.

Expand-only per ADR-007: one new table, nothing existing is altered, so the
old code keeps running against the new schema. The cap of 3 visible photos
is the request schema's (max_length, MEH-3022). Positions are not capped
here: a photo the admin hid keeps its row and must not take one of the
three places. A unique (review_id, position) keeps the order. Rows go with their review
(FK ON DELETE CASCADE), and a review goes with its business or its author
(the existing cascades on producer_reviews).

Downgrade drops the table.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "7b2e4c9a1d58"
down_revision: Union[str, None] = "a4d8f2c6e913"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    # The FK takes a SHARE ROW EXCLUSIVE lock on producer_reviews.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "review_photos",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "review_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producer_reviews.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("url", sa.String(500), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("is_hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("review_id", "position", name="uq_review_photos_position"),
        sa.CheckConstraint("position >= 0", name="ck_review_photos_position"),
    )
    op.create_index("ix_review_photos_review_id", "review_photos", ["review_id"])
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_index("ix_review_photos_review_id", table_name="review_photos")
    op.drop_table("review_photos")
