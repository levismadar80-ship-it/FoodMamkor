"""a note to the business in the sign-up for an event, a workshop or a group buy

Revision ID: b7d3f1a8c5e2
Revises: f2a9d4c7b3e8
Create Date: 2026-12-30 13:00:00.000000+00:00

MEH-4467. What the customer wants the business to know: an allergy, a child who
comes along. Only the business it was written to reads it.

Expand-only (ADR-007): one nullable column on each of two tables, no default,
no foreign key, no index. No row is changed; NULL means nothing was written.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b7d3f1a8c5e2"
down_revision: Union[str, None] = "f2a9d4c7b3e8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("registrations", sa.Column("note", sa.String(300), nullable=True))
    op.add_column("group_buy_commits", sa.Column("note", sa.String(300), nullable=True))


def downgrade() -> None:
    op.drop_column("group_buy_commits", "note")
    op.drop_column("registrations", "note")
