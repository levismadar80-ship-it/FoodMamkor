"""product_orders keeps the customer's answer about an order (MEH-3180)

Revision ID: f3b8d1c6e4a7
Revises: d7a3e9c1f5b8
Create Date: 2026-12-24 16:00:00.000000+00:00

Two columns on product_orders: `buyer_answer`, what the customer said happened
with the order, and `buyer_answer_at`, when. Both are NULL until she answers,
and one is never set without the other. One more kind of notice,
`no_show_email`: the email to a customer whose order was marked «לא הגיע».

Expand-only (ADR-007): two nullable columns with no default and no backfill, so
no stored row is rewritten and every stored row meets both new CHECKs; and a
wider CHECK on the notice kind that every existing row still meets. During the
deploy overlap the older dispatcher meets a `no_show_email` row as a kind it
does not know and raises (MEH-3624), so the row ends `failed` and nothing wrong
is sent.

Downgrade deletes the rows of the new kind first (the narrower CHECK would
reject them) and drops the two columns: the record of those emails and the
customers' answers are lost, nothing else.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py — tests/test_meh3296_order_notifications.py
#        compares the two against the newest revision that defines KINDS.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f3b8d1c6e4a7"
down_revision: Union[str, None] = "d7a3e9c1f5b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ORDERS = "product_orders"
ANSWERS = ("came", "received", "not_received", "paid_more")
ANSWER_CHECK = "product_orders_buyer_answer_check"
DATED_CHECK = "product_orders_buyer_answer_dated"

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
    "day_of",
    "change_accepted",
    "expired",
    "change_unanswered",
    "change_email",
    "no_show_email",
)
ADDED = ("no_show_email",)
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.add_column(ORDERS, sa.Column("buyer_answer", sa.String(20), nullable=True))
    op.add_column(
        ORDERS,
        sa.Column("buyer_answer_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(ANSWER_CHECK, ORDERS, _check_in("buyer_answer", ANSWERS))
    op.create_check_constraint(
        DATED_CHECK, ORDERS, "(buyer_answer IS NULL) = (buyer_answer_at IS NULL)"
    )
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check_in("kind", KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM {TABLE} WHERE kind = 'no_show_email'")
    op.drop_constraint(NAME, TABLE, type_="check")
    narrower = tuple(k for k in KINDS if k not in ADDED)
    op.create_check_constraint(NAME, TABLE, _check_in("kind", narrower))
    op.drop_constraint(DATED_CHECK, ORDERS, type_="check")
    op.drop_constraint(ANSWER_CHECK, ORDERS, type_="check")
    op.drop_column(ORDERS, "buyer_answer_at")
    op.drop_column(ORDERS, "buyer_answer")
