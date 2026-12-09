"""product hidden by admin

Revision ID: b3e7d1a9c5f2
Revises: fc48a0f70c23
Create Date: 2026-12-09 22:00:00.000000+00:00

MEH-3926 (Sapir 09/12/2026 «מאשרת תעשה את 1 עד חמש»; her rule of 09/12:
a migration the thread is unsure of goes to a Fable reviewer, not to her).
The admin hides one product from a page that is already live, also when the
page has an owner, and can show it again. Hiding is reversible on purpose;
deleting a live business's product from the admin stays impossible.

Expand-only per ADR-007: one nullable column, no default, no backfill. Every
existing row is NULL = shown, which is exactly what it is today. Adding a
nullable column without a default is a catalog-only change in Postgres (no
table rewrite), so the lock is brief; lock_timeout bounds it anyway.

Downgrade drops the column. A product that was hidden becomes visible again
(the state before this revision); nothing else is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b3e7d1a9c5f2"
down_revision: Union[str, None] = "fc48a0f70c23"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "products",
        sa.Column("hidden_by_admin_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("products", "hidden_by_admin_at")
