"""meh4467_seller_address

Revision ID: c8d2f5a9e1b4
Revises: b8d2f6a4c1e7
Create Date: 2026-12-31 18:30:00.000000+00:00

MEH-4467. Additive only: one nullable column,
producer_order_settings.seller_address, the address a business chooses to give
the buyer in «פרטי המוכר» (distance-selling disclosure). It starts empty for
everyone, on purpose: the address a business already saved was given on the
promise that it is not published, so nothing is copied from it. While it is
empty buyers see the city, as before. Expand-only per ADR-007; no table added.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c8d2f5a9e1b4"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "producer_order_settings",
        sa.Column("seller_address", sa.String(length=160), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("producer_order_settings", "seller_address")
