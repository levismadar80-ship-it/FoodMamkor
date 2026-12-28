"""meh4113_ready_email_kind

Revision ID: c4f2a8d6e1b9
Revises: b3e7f1a9c5d2
Create Date: 2026-12-01 15:00:00.000000+00:00

MEH-4113: when the business marks an order ready, every buyer gets a WhatsApp
(`ready`, template product_order_ready_v1) and a buyer with an account an email
(`ready_email`). The kind CHECK on product_order_notifications gains both. Expand-only per ADR-007: every existing row keeps a kind the wider CHECK
still allows, and the old code never writes the new value.

During the deploy overlap the older dispatcher meets a `ready` or `ready_email`
row as a kind it does not know and raises (MEH-3624), so the row ends `failed` and
nothing wrong is sent; that order loses one message, and its page still says
«מוכנה».

Downgrade deletes the rows of the new kind first: the narrower CHECK would
reject them otherwise. They are one message each, already sent or skipped.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py — tests/test_meh3296_order_notifications.py
#        compares the two against the newest revision that defines KINDS.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4f2a8d6e1b9"
down_revision: Union[str, None] = "b3e7f1a9c5d2"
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
)
ADDED = ("ready_email", "ready")
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check_in("kind", KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM {TABLE} WHERE kind IN ('ready_email', 'ready')")
    op.drop_constraint(NAME, TABLE, type_="check")
    narrower = tuple(k for k in KINDS if k not in ADDED)
    op.create_check_constraint(NAME, TABLE, _check_in("kind", narrower))
