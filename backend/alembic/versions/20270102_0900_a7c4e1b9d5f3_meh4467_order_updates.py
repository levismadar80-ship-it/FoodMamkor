"""a parcel's tracking number, and the messages of an order that changed

Revision ID: a7c4e1b9d5f3
Revises: d4b8e2a6c9f1
Create Date: 2027-01-02 09:00:00.000000+00:00

MEH-4467. product_orders.tracking_number, and four outbox kinds: `shipped`
(the parcel is on its way), `late` and `edited` (WhatsApp), `edited_email`
(when that WhatsApp cannot reach her).

Expand-only (ADR-007): one nullable column, no default, no backfill, and a
wider CHECK that every existing row still meets. During the deploy overlap the
older dispatcher does not know the kinds and closes such a row as `failed`.

Downgrade drops the column and puts the narrower CHECK back as NOT VALID, then
validates it when no row of a new kind is stored. Where one is, it stays as a
record. One still waiting to be sent is closed first (`skipped`): the narrower
CHECK refuses any later write to it, and the older dispatcher would stop there.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py: tests/test_meh3296_order_notifications.py
#        compares them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a7c4e1b9d5f3"
down_revision: Union[str, None] = "d4b8e2a6c9f1"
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
    "late_email",
    "items_removed",
    "change_waiting",
    "shipped",
    "late",
    "edited",
    "edited_email",
)
ADDED = ("shipped", "late", "edited", "edited_email")
OLD = tuple(k for k in KINDS if k not in ADDED)
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check(kinds: tuple[str, ...]) -> str:
    return f"kind IN ({', '.join(repr(k) for k in kinds)})"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "product_orders",
        sa.Column("tracking_number", sa.String(60), nullable=True),
    )
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check(KINDS))


def downgrade() -> None:
    op.drop_constraint(NAME, TABLE, type_="check")
    op.execute(
        f"UPDATE {TABLE} SET outcome = 'skipped', last_error = 'rolled_back' "
        f"WHERE outcome = 'pending' AND {_check(ADDED)}"
    )
    op.create_check_constraint(
        NAME,
        TABLE,
        _check(OLD),
        postgresql_not_valid=True,
    )
    kept = op.get_bind().scalar(
        sa.text(f"SELECT EXISTS (SELECT 1 FROM {TABLE} WHERE NOT ({_check(OLD)}))")
    )
    if not kept:
        op.execute(f"ALTER TABLE {TABLE} VALIDATE CONSTRAINT {NAME}")
    op.drop_column("product_orders", "tracking_number")
