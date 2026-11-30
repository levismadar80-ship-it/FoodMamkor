"""meh4038_owner_notes

Revision ID: e8f2b4d6a1c3
Revises: d7e1a3c5b9f2
Create Date: 2026-11-30 12:00:00.000000+00:00

MEH-4038: a business writes a private note on an order and on a customer
(«אלרגיה לאגוזים», «לקוחה קבועה»). The buyer never sees either.

- product_orders.owner_note: VARCHAR(500) NULL.
- producer_customer_notes: new table (see app/models/product_order_notes.py),
  one row per (producer_id, phone), phone = product_orders.customer_phone.

Expand-only (ADR-007): a nullable column with no default (Postgres adds it
without rewriting the table) and a new table. The previous container never
reads either. EXPECTED_TABLES 71 -> 72 (docs/ci/meh-4038-expected-tables-72.patch.md).

downgrade() removes the table and the column, and with them every note.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e8f2b4d6a1c3"
down_revision: Union[str, None] = "d7e1a3c5b9f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_orders", sa.Column("owner_note", sa.String(500), nullable=True)
    )
    op.create_table(
        "producer_customer_notes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "producer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("producers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("phone", sa.String(20), nullable=False),
        sa.Column("note", sa.String(500), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint(
            "producer_id", "phone", name="uq_producer_customer_notes_producer_phone"
        ),
    )


def downgrade() -> None:
    op.drop_table("producer_customer_notes")
    op.drop_column("product_orders", "owner_note")
