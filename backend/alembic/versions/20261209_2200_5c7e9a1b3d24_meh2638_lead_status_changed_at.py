"""outreach_leads.status_changed_at: when a lead last changed status

Revision ID: 5c7e9a1b3d24
Revises: e1c7a3f9b5d2
Create Date: 2026-12-09 22:00:00.000000+00:00

MEH-2638 (Sapir 03/11: a suggester's email is kept 180 days after the lead
reaches declined or registered, then deleted). The retention job needs the
moment of that move, and `updated_at` cannot be it: it moves on every edit,
so fixing a phone on an old declined lead would restart the 180 days.

Expand-only per ADR-007: one nullable column, no index (the table holds a few
hundred rows and the job reads it once a day).

The one data step: every lead that is ALREADY declined or registered gets
`status_changed_at = now()`, also one with no suggester details today: a
later suggestion can fill its empty slot without a status move
(routers/business_suggestions.py), and a NULL clock is never erased. Its real move
happened before this column existed, so the true date is unknown; now() is
the latest it can be, which keeps the address the full 180 days and never
deletes early. Leads in an open status stay NULL and are stamped on their
next move. MEH-2633 (the suggester columns) landed 11/2026, so no such row
is older than 180 days today and nothing is lost by starting the clock now.

Downgrade drops the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5c7e9a1b3d24"
down_revision: Union[str, None] = "e1c7a3f9b5d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Read by tests/test_meh2638_suggester_email_retention.py, so the test runs
# this exact statement.
BACKFILL_SQL = """
UPDATE outreach_leads
   SET status_changed_at = (now() AT TIME ZONE 'utc')
 WHERE status IN ('declined', 'registered')
   AND status_changed_at IS NULL
"""


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "outreach_leads",
        sa.Column("status_changed_at", sa.DateTime(), nullable=True),
    )
    op.execute(BACKFILL_SQL)
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_column("outreach_leads", "status_changed_at")
