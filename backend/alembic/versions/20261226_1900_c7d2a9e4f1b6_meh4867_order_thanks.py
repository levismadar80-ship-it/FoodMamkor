"""product_orders keeps the customer's private thank-you (MEH-4867)

Revision ID: c7d2a9e4f1b6
Revises: b6e2d9a4c7f1
Create Date: 2026-12-26 19:00:00.000000+00:00

One column on product_orders: `thanked_at`, when the customer tapped «לשלוח
תודה» on an order she received; NULL = she did not. One more kind of notice,
`buyer_thanks`: the email that tells the business.

Expand-only (ADR-007): a nullable column with no default and no backfill, so no
stored row is rewritten; and a wider CHECK on the notice kind that every
existing row still meets. During the deploy overlap the older dispatcher meets
a `buyer_thanks` row as a kind it does not know: the row ends `failed` or
`skipped`, that one email is not sent, and nothing wrong is sent.

Downgrade deletes the rows of the new kind first (the narrower CHECK would
reject them) and drops the column: the record of those emails and the
thank-yous are lost, nothing else.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py — tests/test_meh3296_order_notifications.py
#        compares the two against the newest revision that defines KINDS.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c7d2a9e4f1b6"
down_revision: Union[str, None] = "b6e2d9a4c7f1"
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
    "day_of",
    "change_accepted",
    "expired",
    "change_unanswered",
    "change_email",
    "no_show_email",
    "buyer_thanks",
)
ADDED = ("buyer_thanks",)
ORDERS = "product_orders"
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _kind_in(values: tuple[str, ...]) -> str:
    return f"kind IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.add_column(
        ORDERS, sa.Column("thanked_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _kind_in(KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM {TABLE} WHERE kind = 'buyer_thanks'")
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(
        NAME, TABLE, _kind_in(tuple(k for k in KINDS if k not in ADDED))
    )
    op.drop_column(ORDERS, "thanked_at")
