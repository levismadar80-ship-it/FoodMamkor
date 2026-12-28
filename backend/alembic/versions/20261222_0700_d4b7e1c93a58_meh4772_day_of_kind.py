"""product_order_notifications kind CHECK gains `day_of` (MEH-4772)

Revision ID: d4b7e1c93a58
Revises: e842bbe84449
Create Date: 2026-12-22 07:00:00.000000+00:00

One more WhatsApp on pickup day, to a buyer who answered neither button of the
day-before reminder. The message is a row of a new kind in the outbox.

Expand-only (ADR-007): no column, no table; a wider CHECK that every existing
row still meets. During the deploy overlap the older dispatcher meets a
`day_of` row as a kind it does not know and raises (MEH-3624), so the row ends
`failed` and nothing wrong is sent.

Downgrade deletes the rows of the new kind first (the narrower CHECK would
reject them): the record of those reminders is lost, nothing else.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py — tests/test_meh3296_order_notifications.py
#        compares the two against the newest revision that defines KINDS.
"""

from typing import Sequence, Union

from alembic import op

revision: str = "d4b7e1c93a58"
down_revision: Union[str, None] = "e842bbe84449"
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
)
ADDED = ("day_of",)
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check_in("kind", KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM {TABLE} WHERE kind IN ('day_of')")
    op.drop_constraint(NAME, TABLE, type_="check")
    narrower = tuple(k for k in KINDS if k not in ADDED)
    op.create_check_constraint(NAME, TABLE, _check_in("kind", narrower))
