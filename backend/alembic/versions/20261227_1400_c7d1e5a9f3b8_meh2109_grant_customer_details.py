"""an owner lets one connected AI app see customer details: oauth_grants.customer_details_since

Revision ID: c7d1e5a9f3b8
Revises: a9d4f7c2e6b1
Create Date: 2026-12-27 14:00:00.000000+00:00

Refs MEH-2109. Expand-only (ADR-007): one nullable column, no default, no
backfill, so every connection that exists today reads as «not allowed». The
CHECK holds on every existing row (the column is NULL). Downgrade drops both.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c7d1e5a9f3b8"
down_revision: Union[str, None] = "a9d4f7c2e6b1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECK = "oauth_grants_customer_details_owner_check"


def upgrade() -> None:
    op.add_column(
        "oauth_grants",
        sa.Column("customer_details_since", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        _CHECK,
        "oauth_grants",
        "customer_details_since IS NULL OR audience = 'owner'",
    )


def downgrade() -> None:
    op.drop_constraint(_CHECK, "oauth_grants", type_="check")
    op.drop_column("oauth_grants", "customer_details_since")
