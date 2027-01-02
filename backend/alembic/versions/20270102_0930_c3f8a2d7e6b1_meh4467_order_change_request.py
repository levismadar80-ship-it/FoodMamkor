"""the buyer asks to move an order the business confirmed

Revision ID: c3f8a2d7e6b1
Revises: a7c4e1b9d5f3
Create Date: 2027-01-02 09:30:00.000000+00:00

MEH-4467. Six columns on product_orders (the time and the address asked for,
when, how many times, and the answer), three outbox kinds: `change_asked` (to
the business), `change_answered` (WhatsApp) and `answered_email` (when
that WhatsApp cannot reach her); `change_asked` also goes to the business's
extra destinations.

Expand-only (ADR-007): nullable columns, one with a constant default, no
backfill, a CHECK on the new answer column (NULL in every stored row), and
wider CHECKs that every existing row still meets. During the
deploy overlap the older dispatcher does not know the kinds and closes such a
row as `failed`.

Downgrade drops the columns and puts the narrower CHECKs back as NOT VALID,
then validates each when no row of a new kind is stored. Where one is, it
stays as a record. One still waiting to be sent is closed first (`skipped`):
the narrower CHECK refuses any later write to it.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py: tests/test_meh3296_order_notifications.py
#        compares them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c3f8a2d7e6b1"
down_revision: Union[str, None] = "a7c4e1b9d5f3"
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
    "change_asked",
    "change_answered",
    "answered_email",
)
ADDED = ("change_asked", "change_answered", "answered_email")
DESTINATION_KINDS = (
    "new_order",
    "buyer_cancelled",
    "change_accepted",
    "expired",
    "change_unanswered",
    "change_asked",
)
OWNER = (
    "product_order_notifications",
    "product_order_notifications_kind_check",
    KINDS,
)
DESTINATION = (
    "product_order_destination_deliveries",
    "product_order_destination_deliveries_kind_check",
    DESTINATION_KINDS,
)
ORDERS = "product_orders"
ANSWER_CHECK = "product_orders_change_answer_check"


def _check(kinds: tuple[str, ...]) -> str:
    return f"kind IN ({', '.join(repr(k) for k in kinds)})"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(ORDERS, sa.Column("asked_slot_start", sa.DateTime(timezone=True)))
    op.add_column(ORDERS, sa.Column("asked_slot_end", sa.DateTime(timezone=True)))
    op.add_column(ORDERS, sa.Column("asked_address", sa.String(300)))
    op.add_column(ORDERS, sa.Column("change_asked_at", sa.DateTime(timezone=True)))
    op.add_column(ORDERS, sa.Column("change_answer", sa.String(10)))
    op.create_check_constraint(
        ANSWER_CHECK, ORDERS, "change_answer IN ('accepted', 'declined')"
    )
    op.add_column(
        ORDERS,
        sa.Column(
            "change_asks",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    for table, name, kinds in (OWNER, DESTINATION):
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, _check(kinds))


def _narrow(table: str, name: str, kinds: tuple[str, ...]) -> None:
    old = _check(tuple(k for k in kinds if k not in ADDED))
    op.drop_constraint(name, table, type_="check")
    op.execute(
        f"UPDATE {table} SET outcome = 'skipped', last_error = 'rolled_back' "
        f"WHERE outcome = 'pending' AND {_check(ADDED)}"
    )
    op.create_check_constraint(name, table, old, postgresql_not_valid=True)
    kept = op.get_bind().scalar(
        sa.text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE NOT ({old}))")
    )
    if not kept:
        op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {name}")


def downgrade() -> None:
    _narrow(*DESTINATION)
    _narrow(*OWNER)
    op.drop_constraint(ANSWER_CHECK, ORDERS, type_="check")
    for column in (
        "change_asks",
        "change_answer",
        "change_asked_at",
        "asked_address",
        "asked_slot_end",
        "asked_slot_start",
    ):
        op.drop_column(ORDERS, column)
