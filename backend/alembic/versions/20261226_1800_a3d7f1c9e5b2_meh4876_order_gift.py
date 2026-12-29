"""product_orders can be a gift: recipient, phone, greeting (MEH-4876)

Revision ID: a3d7f1c9e5b2
Revises: a3e8c5d7f1b2
Create Date: 2026-12-26 18:00:00.000000+00:00

Three nullable columns on product_orders: the name of the person a gift is
for, the phone the business arranges the delivery on, and a greeting. All
three are NULL for an ordinary order. A name never comes without a phone, and
a greeting never without a name.

Expand-only (ADR-007): no default and no backfill, so no stored row is
rewritten and every stored row meets the new CHECK. The previous code does not
read or write these columns, so the deploy overlap is safe.

Downgrade drops the constraint and the columns: the recipients and greetings
of gift orders are lost, nothing else.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a3d7f1c9e5b2"
down_revision: Union[str, None] = "a3e8c5d7f1b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ORDERS = "product_orders"
GIFT_CHECK = "product_orders_gift_check"


def upgrade() -> None:
    op.add_column(
        ORDERS, sa.Column("gift_recipient_name", sa.String(200), nullable=True)
    )
    op.add_column(
        ORDERS, sa.Column("gift_recipient_phone", sa.String(20), nullable=True)
    )
    op.add_column(ORDERS, sa.Column("gift_message", sa.String(300), nullable=True))
    op.create_check_constraint(
        GIFT_CHECK,
        ORDERS,
        "(gift_recipient_name IS NULL) = (gift_recipient_phone IS NULL) AND "
        "(gift_message IS NULL OR gift_recipient_name IS NOT NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(GIFT_CHECK, ORDERS, type_="check")
    op.drop_column(ORDERS, "gift_message")
    op.drop_column(ORDERS, "gift_recipient_phone")
    op.drop_column(ORDERS, "gift_recipient_name")
