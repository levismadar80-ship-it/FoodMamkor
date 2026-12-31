"""a sign-up remembers that it was asked for a review

Revision ID: e4b7c1f9a5d2
Revises: d6e1a4c8b3f7
Create Date: 2026-12-29 22:00:00.000000+00:00

MEH-4467. The evening after an event or a workshop, whoever signed up on the
site gets one email that asks how it was. registrations.review_requested_at is
the stamp that keeps it to one: written and committed before the email leaves.

Expand-only (ADR-007): one nullable column with no default. No row is changed.
Downgrade drops it; the emails stop with the code that sends them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e4b7c1f9a5d2"
down_revision: Union[str, None] = "d6e1a4c8b3f7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "registrations",
        sa.Column("review_requested_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("registrations", "review_requested_at")
