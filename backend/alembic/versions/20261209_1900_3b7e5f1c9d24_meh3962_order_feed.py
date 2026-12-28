"""meh3962_order_feed

Revision ID: 3b7e5f1c9d24
Revises: c4a8e2b6d1f3
Create Date: 2026-12-09 19:00:00.000000+00:00

MEH-3962: a business's private calendar link (Google Calendar's «secret
address in iCal format»). One row per business: the sha256 of the token in
the link. A new link replaces the row; deleting the row turns the link off.

- producer_order_feeds.producer_id: PK, FK producers.id ON DELETE CASCADE.
- producer_order_feeds.token_hash: CHAR(64), unique (the feed's lookup).
- producer_order_feeds.created_at: when the link was made.
- producer_order_feeds.updated_at: when it was last replaced (MEH-4460).

Expand-only (ADR-007): a new table the previous container never reads.
downgrade() drops it, and every link stops working.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "3b7e5f1c9d24"
down_revision: Union[str, None] = "c4a8e2b6d1f3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "producer_order_feeds",
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("token_hash", sa.CHAR(64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("token_hash", name="producer_order_feeds_token_hash_key"),
    )


def downgrade() -> None:
    op.drop_table("producer_order_feeds")
