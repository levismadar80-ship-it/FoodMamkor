"""newsletter consent proof

Revision ID: c7e1a9d3f5b2
Revises: e5b8d2f4a6c1
Create Date: 2026-12-03 17:00:00.000000+00:00

Holiday campaigns, part A (MEH-4210, Sapir 03/12/2026). Section 30A of the
Communications Law puts the burden of proving consent on the sender. The
table kept only `created_at`, which cannot tell a row that went through the
double opt-in (MEH-3300) from a row written before it. Two columns record the
proof when the confirm link is clicked: when (`consented_at`) and which
wording she saw (`consent_version`, a key from app/routers/marketing.py).

Expand-only per ADR-007: two nullable columns, no default, no backfill. NULL
means "consent not proven"; such a row gets no campaign. Old code never names
the columns, so the deploy overlap is safe in both directions.

Downgrade drops both columns and with them the consent record.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c7e1a9d3f5b2"
down_revision: Union[str, None] = "e5b8d2f4a6c1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "newsletter_subscribers",
        sa.Column("consented_at", sa.DateTime(), nullable=True),
    )
    op.add_column(
        "newsletter_subscribers",
        sa.Column("consent_version", sa.String(40), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("newsletter_subscribers", "consent_version")
    op.drop_column("newsletter_subscribers", "consented_at")
