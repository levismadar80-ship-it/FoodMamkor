"""product_orders.arrival_confirmed_at

Revision ID: c5c6b6e6da62
Revises: a7c4e2f9b1d3
Create Date: 2026-12-15 22:00:00.000000+00:00

Sapir 15/12/2026: the day-before WhatsApp of a pickup order gets a quick-reply
button «אני מגיע/ה לאסוף» (product_order_tomorrow_v3, like Ontopo's arrival
confirmation). A tap marks the order, and the business sees «אישרו בוואטסאפ שיגיעו לאסוף».

- product_orders.arrival_confirmed_at: DateTime NULL. NULL = the buyer did not
  confirm. Written once, by services/product_order_arrival.py.

Expand-only (ADR-007): one nullable column with no default, so every existing
order reads NULL; Postgres adds it without rewriting the table, and the
previous container never reads it.

Not a status value: confirming changes nothing about where the order is
(confirmed / ready), so it is a fact next to the status, like paid_at.

downgrade() drops the column: the confirmations are lost, nothing else changes.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c5c6b6e6da62"
down_revision: Union[str, None] = "a7c4e2f9b1d3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_orders",
        sa.Column("arrival_confirmed_at", sa.DateTime(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("product_orders", "arrival_confirmed_at")
