"""product_restock_requests

Revision ID: c7e1a3f5b9d2
Revises: b2d4f6a8c0e3
Create Date: 2026-11-29 20:00:00.000000+00:00

MEH-4000 follow-up (Sapir 29/11): «לעדכן אותי» on a product the business
marked «אזל כרגע». A signed-in buyer asks once; when the product is back in
stock one email goes out and the request is deleted.

- product_restock_requests: new table (see app/models/product_restock.py).

Expand-only (ADR-007): a new table that nothing existing reads. The previous
container never touches it.

downgrade() drops the table: waiting buyers get no email, nothing else
changes.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c7e1a3f5b9d2"
down_revision: Union[str, None] = "b2d4f6a8c0e3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "product_restock_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "product_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint(
            "user_id", "product_id", name="uq_product_restock_requests_user_product"
        ),
    )
    op.create_index(
        "ix_product_restock_requests_product_id",
        "product_restock_requests",
        ["product_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_product_restock_requests_product_id", table_name="product_restock_requests"
    )
    op.drop_table("product_restock_requests")
