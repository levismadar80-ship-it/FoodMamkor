"""producers.opening_date: «נפתח בקרוב» until the day the business opens

Revision ID: a4d8f2c6e913
Revises: b3e7d1a9c524
Create Date: 2026-12-10 23:00:00.000000+00:00

MEH-4571 (Sapir 10/12, Google's «opening date»): a business can be on the
site before it opens. Until `opening_date` (an Israel calendar day) the page
says «נפתח ב־…» and takes no site orders; from that day the read compares
with israel_today() and the label is gone, so no job clears it.

Expand-only per ADR-007: one nullable column, no default, no backfill, no
index (read per row, never filtered on). Every existing row stays NULL, which
means "already open", today's behaviour.

Downgrade drops the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a4d8f2c6e913"
down_revision: Union[str, None] = "b3e7d1a9c524"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23 (lock_timeout): never queue every
    # producers read behind a long transaction.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("producers", sa.Column("opening_date", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("producers", "opening_date")
