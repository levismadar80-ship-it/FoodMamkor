"""order message kinds: what became of an order the business is waiting on

Revision ID: b3f7c9e2a4d6
Revises: a6d2f8b4c1e7
Create Date: 2026-12-24 21:00:00.000000+00:00

MEH-4467. Three emails to the business and one to the buyer, each a row of a
new kind in the outbox: `change_accepted`, `expired`, `change_unanswered` (also
in the lane of the business's extra addresses) and `change_email`.

Expand-only (ADR-007): no column, no table; two wider CHECKs that every
existing row still meets. During the deploy overlap the older dispatcher meets
such a row as a kind it does not know and raises (MEH-3624), so the row ends
`failed` and nothing wrong is sent. One exception: in the lane of the
business's extra addresses the older code words every kind it does not know as
«הזמנה בוטלה», which is untrue for `change_accepted`. It needs a buyer to
accept a change in those minutes at a business with an extra address. After a
code rollback, skip the pending rows of these kinds first. From this release
on, an unknown kind raises in both lanes.

Downgrade deletes the rows of the new kinds first (the narrower CHECK would
reject them): the record of those emails is lost, nothing else.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py, nor DESTINATION_KINDS without
#        ORDER_DESTINATION_DELIVERY_KINDS in app/models/order_destinations.py:
#        tests/test_meh3296_order_notifications.py and
#        tests/test_order_answer_emails.py compare them.
"""

from typing import Sequence, Union

from alembic import op

revision: str = "b3f7c9e2a4d6"
down_revision: Union[str, None] = "a6d2f8b4c1e7"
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
)
DESTINATION_KINDS = (
    "new_order",
    "buyer_cancelled",
    "change_accepted",
    "expired",
    "change_unanswered",
)
ADDED = ("change_accepted", "expired", "change_unanswered", "change_email")
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"
DESTINATION_NAME = "product_order_destination_deliveries_kind_check"
DESTINATION_TABLE = "product_order_destination_deliveries"


def _check_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def _replace(name: str, table: str, kinds: tuple[str, ...]) -> None:
    op.drop_constraint(name, table, type_="check")
    op.create_check_constraint(name, table, _check_in("kind", kinds))


def upgrade() -> None:
    _replace(NAME, TABLE, KINDS)
    _replace(DESTINATION_NAME, DESTINATION_TABLE, DESTINATION_KINDS)


def downgrade() -> None:
    added = _check_in("kind", ADDED)
    op.execute(f"DELETE FROM {TABLE} WHERE {added}")
    op.execute(f"DELETE FROM {DESTINATION_TABLE} WHERE {added}")
    _replace(NAME, TABLE, tuple(k for k in KINDS if k not in ADDED))
    _replace(
        DESTINATION_NAME,
        DESTINATION_TABLE,
        tuple(k for k in DESTINATION_KINDS if k not in ADDED),
    )
