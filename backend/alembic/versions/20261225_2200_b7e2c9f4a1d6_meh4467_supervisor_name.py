"""meh4467_supervisor_name

Revision ID: b7e2c9f4a1d6
Revises: c2e7a4d9f1b6
Create Date: 2026-12-25 22:00:00.000000+00:00

MEH-4467 «מי משגיח»: the supervising bodies ride on the kashrut request table
as badge codes. A body that is not on the closed list is typed by the business,
and its name is stored here.

Expand-only per ADR-007: one nullable column, no backfill, no constraint. The
old code never reads it, so the deploy overlap is safe.

Downgrade drops the column; a business with an unlisted body stops showing its
name until the column returns (the request row itself stays).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7e2c9f4a1d6"
down_revision: Union[str, None] = "c2e7a4d9f1b6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "kashrut_badge_requests",
        sa.Column("supervisor_name", sa.String(length=80), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("kashrut_badge_requests", "supervisor_name")
