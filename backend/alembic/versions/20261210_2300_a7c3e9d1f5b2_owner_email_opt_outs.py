"""producers.email_opt_outs + kashrut_reminder_sent_at: owner email categories

Revision ID: a7c3e9d1f5b2
Revises: 5c7e9a1b3d24
Create Date: 2026-12-10 23:00:00.000000+00:00

Notifications audit (Sapir 10/12/2026, «תסדר את מה שצריך מאשרת»): every
non-transactional email to a business belongs to a category it can stop from
the email itself (services/owner_email_prefs.py). email_opt_outs holds the
stopped categories; '{}' (every existing row) = all on, the default.
kashrut_reminder_sent_at caps the admin's kashrut-expiry WhatsApp at once per
7 days per business.

Expand-only per ADR-007: one NOT NULL column with a constant server default
(no table rewrite on PostgreSQL 11+) and one nullable column, no backfill.
Downgrade drops both; the opt-outs are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "a7c3e9d1f5b2"
down_revision: Union[str, None] = "5c7e9a1b3d24"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_2300_e1c7a3f9b5d2_meh4476_kashrut_none_declared.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column(
            "email_opt_outs",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::text[]"),
        ),
    )
    op.add_column(
        "producers",
        sa.Column("kashrut_reminder_sent_at", sa.DateTime(), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("producers", "kashrut_reminder_sent_at")
    op.drop_column("producers", "email_opt_outs")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
