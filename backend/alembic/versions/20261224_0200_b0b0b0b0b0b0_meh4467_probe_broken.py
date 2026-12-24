"""PROBE, never merged: broken on purpose to see both migration checks go red

Revision ID: b0b0b0b0b0b0
Revises: a6d2f8b4c1e7
Create Date: 2026-12-24 02:00:00.000000+00:00

The next commit on this branch removes it. The way back leaves the column in
place (migration-timing), and the index is built with a write lock (squawk).
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "b0b0b0b0b0b0"
down_revision: Union[str, None] = "a6d2f8b4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("static_pages", sa.Column("meh4467_probe", sa.String(), nullable=True))
    op.create_index("ix_meh4467_probe", "static_pages", ["meh4467_probe"])


def downgrade() -> None:
    pass
