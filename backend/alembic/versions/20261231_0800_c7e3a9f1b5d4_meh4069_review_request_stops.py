"""who asked for no more review-request emails

Revision ID: c7e3a9f1b5d4
Revises: b8d2f6a4c1e7
Create Date: 2026-12-31 08:00:00.000000+00:00

MEH-4069. The «איך היה?» email gets a stop link; this is where a stop is kept.

Expand-only (ADR-007): one new, empty table; nothing existing changes.
Downgrade drops it, and with it who asked to stop.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c7e3a9f1b5d4"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "review_request_stops",
        sa.Column("email", sa.String(length=200), nullable=False),
        *(
            sa.Column(
                name,
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            )
            for name in ("created_at", "updated_at")
        ),
        sa.PrimaryKeyConstraint("email", name="pk_review_request_stops"),
    )


def downgrade() -> None:
    op.drop_table("review_request_stops")
