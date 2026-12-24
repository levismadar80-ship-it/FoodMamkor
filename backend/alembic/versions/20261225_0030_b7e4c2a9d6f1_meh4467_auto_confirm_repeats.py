"""producer_order_settings.auto_confirm_repeats

Revision ID: b7e4c2a9d6f1
Revises: a6d2f8b4c1e7
Create Date: 2026-12-25 00:30:00.000000+00:00

Refs MEH-4467 (Sapir 24/12/2026 «מאשרת הכל»): a business that approves every
order by hand may let the site approve only the weekly orders it has already
approved once.

Expand-only per ADR-007: one boolean with a server default. Off for every
existing business, and the previous container never reads it. Downgrade drops
it, and every weekly order waits for the business again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7e4c2a9d6f1"
down_revision: Union[str, None] = "a6d2f8b4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261207_1000_d2f6a8c4e1b7_meh4390_custom_requests.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producer_order_settings",
        sa.Column(
            "auto_confirm_repeats",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("producer_order_settings", "auto_confirm_repeats")
