"""what ran out and came off an order: product_orders.removed_items

Revision ID: c7d2e9f4a1b6
Revises: a5d7f9b1c3e6
Create Date: 2026-12-29 03:00:00.000000+00:00

MEH-4467. «נגמר» takes a line off an order that was already confirmed; the
buyer's page and one email (outbox kind `items_removed`) tell her what.

Expand-only (ADR-007): one nullable column, no default, no backfill, and a
wider CHECK that every existing row still meets. During the deploy overlap the
older dispatcher does not know the kind and closes such a row as `failed`.

Downgrade drops the column and puts the narrower CHECK back as NOT VALID, then
validates it when no row of the new kind is stored. Where one is, it stays as a
record and only new ones are refused.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py: tests/test_meh3296_order_notifications.py
#        compares them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c7d2e9f4a1b6"
down_revision: Union[str, None] = "a5d7f9b1c3e6"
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
)
ADDED = "items_removed"
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check(kinds: tuple[str, ...]) -> str:
    return f"kind IN ({', '.join(repr(k) for k in kinds)})"


def upgrade() -> None:
    op.add_column(
        "product_orders",
        sa.Column("removed_items", postgresql.JSONB(), nullable=True),
    )
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check(KINDS))


def downgrade() -> None:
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
    op.drop_column("product_orders", "removed_items")
