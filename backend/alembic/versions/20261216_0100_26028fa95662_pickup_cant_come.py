"""product_orders.arrival_asked_at + arrival_cant_at, notice kind buyer_cant_come

Revision ID: 26028fa95662
Revises: c5c6b6e6da62
Create Date: 2026-12-16 01:00:00.000000+00:00

Sapir 16/12/2026 (decision card, «רשימה + כפתור לא מסתדר לי»): the day-before
WhatsApp of a pickup order gets a second quick-reply button «לא מסתדר לי»
(product_order_tomorrow_v4), and the business sees on each order whether the
buyer confirmed, asked to rearrange, or has not answered yet (Square's tick /
question mark per appointment).

- product_orders.arrival_asked_at: DateTime NULL. When a reminder that carries
  the buttons (v3 or v4) was accepted by Meta; NULL = the buyer was never
  asked (a delivery order, v2, or an order from before). Written by
  services/product_order_outbox.py only.
- product_orders.arrival_cant_at: DateTime NULL. When the buyer tapped
  «לא מסתדר לי»; NULL = never. Written by services/product_order_arrival.py
  only. It does not cancel the order: the business decides.
- product_order_notifications kind CHECK gains `buyer_cant_come`: the email
  that tells the business at once.

Expand-only (ADR-007): two nullable columns with no default (no table rewrite;
the previous container never reads them), and a wider CHECK that every
existing row still meets. During the deploy overlap the older dispatcher
meets a `buyer_cant_come` row as a kind it does not know and raises
(MEH-3624), so the row ends `failed` and nothing wrong is sent; the business
still sees the request on the order card.

Downgrade deletes the rows of the new kind first (the narrower CHECK would
reject them), then drops both columns: the answers are lost, nothing else.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py — tests/test_meh3296_order_notifications.py
#        compares the two against the newest revision that defines KINDS.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "26028fa95662"
down_revision: Union[str, None] = "c5c6b6e6da62"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

KINDS = (
    "new_order",
    "business_reminder",
    "confirmed",
    "change_proposed",
    "closed",
    "buyer_cancelled",
    "day_before",
    "review_request",
    "received",
    "closed_email",
    "ready_email",
    "ready",
    "buyer_cant_come",
)
ADDED = ("buyer_cant_come",)
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.add_column(
        "product_orders", sa.Column("arrival_asked_at", sa.DateTime(), nullable=True)
    )
    op.add_column(
        "product_orders", sa.Column("arrival_cant_at", sa.DateTime(), nullable=True)
    )
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check_in("kind", KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM {TABLE} WHERE kind IN ('buyer_cant_come')")
    op.drop_constraint(NAME, TABLE, type_="check")
    narrower = tuple(k for k in KINDS if k not in ADDED)
    op.create_check_constraint(NAME, TABLE, _check_in("kind", narrower))
    op.drop_column("product_orders", "arrival_cant_at")
    op.drop_column("product_orders", "arrival_asked_at")
