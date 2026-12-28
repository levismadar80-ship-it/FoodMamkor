"""meh3962_order_payments

Revision ID: a6b6d4689a56
Revises: b3d5f7a9c1e4 (re-chained in train 2: was fc48a0f70c23)
Create Date: 2026-12-09 14:00:00.000000+00:00

MEH-3962: a business logs what a buyer paid it on an order (a deposit, then
the balance), after Cake it. The site moves no money (ADR-042 §5); this is the
business's own record. See app/models/product_order_payments.py.

- product_order_payments: new table, FK order_id -> product_orders (CASCADE,
  indexed), created_by -> users (SET NULL). CHECK on amount (1..10,000,000
  agorot) and on method (the five methods of «איך משלמים לעסק?»).

Expand-only (ADR-007): a new table the previous container never reads. No
backfill: an order marked paid before this keeps paid_at with no rows.

downgrade() drops the table and every logged payment with it.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "a6b6d4689a56"
down_revision: Union[str, None] = "b3d5f7a9c1e4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "product_order_payments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "order_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("product_orders.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("amount_agorot", sa.Integer(), nullable=False),
        sa.Column("method", sa.String(20), nullable=False),
        sa.Column("paid_on", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.CheckConstraint(
            "amount_agorot > 0 AND amount_agorot <= 10000000",
            name="product_order_payments_amount_check",
        ),
        sa.CheckConstraint(
            "method IN ('bit', 'paybox', 'bank_transfer', 'cash', 'credit_card')",
            name="product_order_payments_method_check",
        ),
    )
    op.create_index(
        "ix_product_order_payments_order_id",
        "product_order_payments",
        ["order_id"],
    )
    op.create_index(
        "ix_product_order_payments_created_by",
        "product_order_payments",
        ["created_by"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_product_order_payments_created_by", table_name="product_order_payments"
    )
    op.drop_index(
        "ix_product_order_payments_order_id", table_name="product_order_payments"
    )
    op.drop_table("product_order_payments")
