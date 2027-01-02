"""meh4467_private_pickup_address

Revision ID: f3a8c6e1d2b9
Revises: d4b8e2a6c9f1
Create Date: 2027-01-02 12:00:00.000000+00:00

MEH-4467 (Sapir, card 02/01/2027 11:15 IL). Additive only: one nullable
column, producer_locations.private_pickup_address: the address a home
business (an approximate point) writes for buyers whose order she confirmed
herself. Empty for every existing row, never filled from `address` or
`pickup_note`. Expand-only per ADR-007. Downgrade drops the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f3a8c6e1d2b9"
down_revision: Union[str, None] = "d4b8e2a6c9f1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "producer_locations",
        sa.Column("private_pickup_address", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("producer_locations", "private_pickup_address")
