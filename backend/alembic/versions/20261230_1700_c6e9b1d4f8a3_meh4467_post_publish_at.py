"""meh4467_post_publish_at

Revision ID: c6e9b1d4f8a3
Revises: b8d2f6a4c1e7
Create Date: 2026-12-30 17:00:00.000000+00:00

MEH-4467 (Sapir 30/12/2026): an update of a business that goes up at a time
she chose.

Additive only (ADR-007 expand), two columns on `producer_posts`:

  - `publish_at` TIMESTAMPTZ NULL: the time it goes up. NULL is an update that
    is already on the page, so every existing row keeps its meaning.
  - `alert_held` BOOLEAN NOT NULL DEFAULT false: the AI check was unsure about
    the text, so nobody is alerted when it goes up. An update that goes up at
    once needs no memory of it. A constant default is a metadata-only change
    on Postgres 11+ (no table rewrite).

No existing column, row or constraint changes. Downgrade drops both.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c6e9b1d4f8a3"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("producer_posts", sa.Column("publish_at", sa.DateTime(timezone=True)))
    op.add_column(
        "producer_posts",
        sa.Column(
            "alert_held", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
    )


def downgrade() -> None:
    op.drop_column("producer_posts", "alert_held")
    op.drop_column("producer_posts", "publish_at")
