"""an order keeps the cancelling hours it was sent with

Revision ID: a3e8c5d7f1b2
Revises: f2d6b9e4a1c7
Create Date: 2026-12-27 18:00:00.000000+00:00

MEH-4900. Expand-only (ADR-007): one nullable column. An order from before it
stays NULL and follows the business's setting of today, as it does now.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a3e8c5d7f1b2"
down_revision: Union[str, None] = "f2d6b9e4a1c7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_orders", sa.Column("cancel_cutoff_hours", sa.Integer(), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("product_orders", "cancel_cutoff_hours")
