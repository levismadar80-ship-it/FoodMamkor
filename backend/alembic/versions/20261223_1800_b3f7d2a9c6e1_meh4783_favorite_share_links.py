"""meh4783_favorite_share_links

Revision ID: b3f7d2a9c6e1
Revises: a5c7e1d9b3f4
Create Date: 2026-12-23 18:00:00.000000+00:00

MEH-4783: the link through which a user shows the businesses they saved. One
row per user; deleting the row turns the link off.

- favorite_share_links.user_id: PK, FK users.id ON DELETE CASCADE.
- favorite_share_links.token: VARCHAR(32), unique (the public page's lookup).
- favorite_share_links.created_at / updated_at (MEH-4460 base rule).

Expand-only (ADR-007): a new table the previous container never reads.
downgrade() removes it, and every shared link stops working; no saved business
is touched.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b3f7d2a9c6e1"
down_revision: Union[str, None] = "a5c7e1d9b3f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "favorite_share_links",
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey(
                "users.id",
                ondelete="CASCADE",
                name="fk_favorite_share_links_user_id_users",
            ),
            nullable=False,
        ),
        sa.Column("token", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        # MEH-4443: the names the models' naming convention gives.
        sa.PrimaryKeyConstraint("user_id", name="pk_favorite_share_links"),
        sa.UniqueConstraint("token", name="uq_favorite_share_links_token"),
    )


def downgrade() -> None:
    op.drop_table("favorite_share_links")
