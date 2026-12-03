"""producer video (one link per business)

Revision ID: d8b2f4a6c1e9
Revises: c7e3a9d1f5b2
Create Date: 2026-12-04 01:00:00.000000+00:00

MEH-339 (Sapir 03/12/2026): a business can show one video on its page, as a
link to YouTube, Instagram or Facebook. The admin approves it first; the
approved video stays live while a new link waits.

Expand-only per ADR-007: eight nullable columns plus one NOT NULL column with a
server default ('unchecked'), which Postgres 11+ adds without a table rewrite.
Old code never names any of them. Each ADD COLUMN takes a brief ACCESS
EXCLUSIVE lock on `producers`, the busiest table; `lock_timeout` 5s makes the
revision fail fast instead of queueing every request behind a long read (the
same guard as e5b7c3d9a1f4).

Downgrade drops the nine columns; every business loses its video.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d8b2f4a6c1e9"
down_revision: Union[str, None] = "c7e3a9d1f5b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_NULLABLE = (
    ("video_provider", sa.String(20)),
    ("video_id", sa.String(100)),
    ("video_verified_at", sa.DateTime(timezone=True)),
    ("video_pending_provider", sa.String(20)),
    ("video_pending_id", sa.String(100)),
    ("video_pending_at", sa.DateTime(timezone=True)),
    ("video_rejection_reason", sa.Text()),
    ("video_checked_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for name, type_ in _NULLABLE:
        op.add_column("producers", sa.Column(name, type_, nullable=True))
    op.add_column(
        "producers",
        sa.Column(
            "video_status",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'unchecked'"),
        ),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("producers", "video_status")
    for name, _ in reversed(_NULLABLE):
        op.drop_column("producers", name)
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
