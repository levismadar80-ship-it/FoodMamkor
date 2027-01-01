"""a queued email says what it is about

Revision ID: d8f1a4c6e2b9
Revises: a9d3f6b2c871
Create Date: 2026-12-30 01:00:00.000000+00:00

MEH-4467. Expand-only (ADR-007): one nullable column with no default. An email
queued before it stays NULL and goes out as it does now.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d8f1a4c6e2b9"
down_revision: Union[str, None] = "a9d3f6b2c871"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("email_outbox", sa.Column("about", sa.String(60), nullable=True))


def downgrade() -> None:
    op.drop_column("email_outbox", "about")
