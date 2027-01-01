"""a bag rating says whether its buyer was told that the business sees it

Revision ID: f2a9d4c7b3e8
Revises: e4b7c1d9a2f6
Create Date: 2026-12-30 12:00:00.000000+00:00

MEH-4467. The form used to say that a rating outside the business page «stays
with us». It now says that the business sees it without a name, and only a
rating given under that text may be counted for the business.

`contents_text` is what she wrote, in her own words, was in the bag.

Expand-only (ADR-007): two columns, no foreign key and no index. `owner_sees` is
NOT NULL with a constant default, which PostgreSQL stores once without rewriting
the table. False means the buyer was not told, as in every rating written until
now, and that rating is never shown to the business.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f2a9d4c7b3e8"
down_revision: Union[str, None] = "e4b7c1d9a2f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "rescue_reviews",
        sa.Column(
            "owner_sees",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "rescue_reviews", sa.Column("contents_text", sa.String(120), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("rescue_reviews", "contents_text")
    op.drop_column("rescue_reviews", "owner_sees")
