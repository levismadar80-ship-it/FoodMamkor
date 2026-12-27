"""an order that runs late: product_orders.late_from_start, kind late_email

Revision ID: c4a9e7d2b6f3
Revises: e7a2c5f9b1d4
Create Date: 2026-12-27 09:00:00.000000+00:00

MEH-4035. After confirming, the business may give a later hour on the same day.

- product_orders.late_from_start: the hour before the first delay; NULL =
  never late. The new hour is handover_start / handover_end.
- product_order_notifications kind CHECK gains `late_email`.

Expand-only (ADR-007): one nullable column, no default, no backfill, and a
wider CHECK that every existing row still meets. Downgrade deletes the rows of
the new kind (the narrower CHECK would reject them) and drops the column.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c4a9e7d2b6f3"
down_revision: Union[str, None] = "e7a2c5f9b1d4"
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
)
ADDED = ("late_email",)
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.add_column(
        "product_orders",
        sa.Column("late_from_start", sa.DateTime(timezone=True), nullable=True),
    )
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check_in("kind", KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM {TABLE} WHERE kind = 'late_email'")
    op.drop_constraint(NAME, TABLE, type_="check")
    narrower = tuple(k for k in KINDS if k not in ADDED)
    op.create_check_constraint(NAME, TABLE, _check_in("kind", narrower))
    op.drop_column("product_orders", "late_from_start")
