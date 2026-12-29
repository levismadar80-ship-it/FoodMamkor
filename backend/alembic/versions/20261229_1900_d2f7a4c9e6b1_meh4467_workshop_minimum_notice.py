"""experiences.min_notice_for: the day the business was told about (MEH-4467)

Revision ID: d2f7a4c9e6b1
Revises: c5b9e3a7f2d8
Create Date: 2026-12-29 19:00:00.000000+00:00

A page says a workshop opens at a number of sign-ups. Two evenings before a day
that has fewer, the business gets one email. This column holds the day that
email was about, so a second run the same evening sends nothing, and a workshop
moved to another day is told about again.

Expand-only (ADR-007): one nullable column, no default and no backfill.
Downgrade drops it: the record of which day was told is lost, nothing else.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d2f7a4c9e6b1"
down_revision: Union[str, None] = "c5b9e3a7f2d8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("experiences", sa.Column("min_notice_for", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("experiences", "min_notice_for")
