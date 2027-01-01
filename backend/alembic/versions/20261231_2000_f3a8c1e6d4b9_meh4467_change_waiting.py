"""order outbox: the reminder of a change nobody answered, «change_waiting»

Revision ID: f3a8c1e6d4b9
Revises: c5e8a2f7d1b4
Create Date: 2026-12-31 20:00:00.000000+00:00

MEH-4467. A buyer who does not answer the change a business proposed loses
the order when the time is up. She now gets one reminder before that.

Expand-only (ADR-007): a wider CHECK that every existing row still meets; no
row is changed. During the deploy overlap the older dispatcher does not know
the kind and closes such a row as `failed`.

Downgrade closes the reminders that still wait, then puts the narrower CHECK
back as NOT VALID and validates it when no row of the new kind is stored. NOT
VALID still checks every UPDATE, so a waiting row the dispatcher could not
close would come up first on every round and hold back the messages after it.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py: tests/test_meh3296_order_notifications.py
#        compares them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f3a8c1e6d4b9"
down_revision: Union[str, None] = "c5e8a2f7d1b4"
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
)
ADDED = "change_waiting"
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check(kinds: tuple[str, ...]) -> str:
    return f"kind IN ({', '.join(repr(k) for k in kinds)})"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check(KINDS))


def downgrade() -> None:
    op.get_bind().execute(
        sa.text(
            f"UPDATE {TABLE} SET outcome = 'skipped', last_error = 'rolled_back' "
            "WHERE kind = :kind AND outcome = 'pending'"
        ),
        {"kind": ADDED},
    )
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(
        NAME,
        TABLE,
        _check(tuple(k for k in KINDS if k != ADDED)),
        postgresql_not_valid=True,
    )
    kept = op.get_bind().scalar(
        sa.text(f"SELECT EXISTS (SELECT 1 FROM {TABLE} WHERE kind = :kind)"),
        {"kind": ADDED},
    )
    if not kept:
        op.execute(f"ALTER TABLE {TABLE} VALIDATE CONSTRAINT {NAME}")
