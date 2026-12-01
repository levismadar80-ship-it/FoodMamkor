"""meh4066_buyer_email_kinds

Revision ID: b3e7f1a9c5d2
Revises: 253d84bdd6cf
Create Date: 2026-11-30 22:00:00.000000+00:00

MEH-4066: a buyer with an account gets two more emails about her order — one
when she sends it (`received`), and one when it closes without being handed
over (`closed_email`: declined, cancelled by the business, or expired). The
kind CHECK on product_order_notifications gains both. Expand-only per ADR-007:
every existing row keeps a kind the wider CHECK still allows, and the old code
never writes the new values.

Two new kinds, not a new channel on `closed`: the pre-MEH-4066 dispatcher would
send a (`closed`, `email`) row down its buyer WhatsApp path, a second «בוטלה»
WhatsApp to the same phone during the deploy overlap. On a kind it does not
know it raises (MEH-3624), so a row it meets during the overlap ends `failed`
and nothing wrong is sent.
The cost: an order born during the overlap loses its `received` email (or
a `closed_email`), because a failed row is not retried. It is one email; the
order page and the WhatsApps still tell the buyer.

Downgrade deletes the rows of the two kinds first: the narrower CHECK would
reject them otherwise. They are one email each, already sent or skipped.

# DO NOT edit KINDS here without PRODUCT_ORDER_NOTICE_KINDS in
#        app/models/product_orders.py — tests/test_meh3296_order_notifications.py
#        compares the two against the newest revision that defines KINDS.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b3e7f1a9c5d2"
down_revision: Union[str, None] = "253d84bdd6cf"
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
)
ADDED = ("received", "closed_email")
NAME = "product_order_notifications_kind_check"
TABLE = "product_order_notifications"


def _check_in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.drop_constraint(NAME, TABLE, type_="check")
    op.create_check_constraint(NAME, TABLE, _check_in("kind", KINDS))


def downgrade() -> None:
    op.execute(f"DELETE FROM {TABLE} WHERE kind IN ('received', 'closed_email')")
    op.drop_constraint(NAME, TABLE, type_="check")
    narrower = tuple(k for k in KINDS if k not in ADDED)
    op.create_check_constraint(NAME, TABLE, _check_in("kind", narrower))
