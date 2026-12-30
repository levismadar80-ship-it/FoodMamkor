"""a workshop says what the price covers and which allergens are in the food

Revision ID: e4b7c1d9a2f6
Revises: b8d2f6a4c1e7
Create Date: 2026-12-30 11:00:00.000000+00:00

MEH-4467. Expand-only (ADR-007): two nullable columns with no default, no index
and no foreign key. No row is changed: an older workshop says nothing about
either, and its page then says that no allergens were declared.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e4b7c1d9a2f6"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("experiences", sa.Column("included", sa.Text(), nullable=True))
    op.add_column(
        "experiences",
        sa.Column("allergens", postgresql.ARRAY(sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("experiences", "allergens")
    op.drop_column("experiences", "included")
