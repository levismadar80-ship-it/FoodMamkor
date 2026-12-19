"""widen five name columns to the length of the name they copy (MEH-4443)

Revision ID: 153934643da5
Revises: 5c1e9a7d3b20
Create Date: 2026-12-16 00:45:00.000000+00:00

MEH-4443 follow-up (Sapir 15/12/2026 «תתקן את כל מה שצריך»): the varchar
audit found columns narrower than the value they copy, so a long real name
failed the whole write (a 500, or now a 422) or was cut by our own code:

- producer_name_change_requests.current_name / requested_name 100 -> 200:
  the request copies producers.name, which is 200. A business with a name of
  101-200 characters could not file a rename at all.
- rescue_offers.item_name 120 -> 200: filled from products.name (200), which
  the code cut to 120 without saying so.
- product_orders.customer_name / product_order_repeats.customer_name
  120 -> 200: filled from users.name (200); a longer account name could not
  order through the AI assistant.

Widening a varchar is a catalog-only change in Postgres (no table rewrite,
no index rebuild), so each ALTER holds its ACCESS EXCLUSIVE lock for a moment;
env.py's lock_timeout (5 s) makes a busy table fail fast and the deploy retry.

Downgrade narrows back. It fails if a longer value was stored meanwhile,
which is the honest outcome: narrowing would have to cut someone's name.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "153934643da5"
down_revision: Union[str, Sequence[str], None] = "5c1e9a7d3b20"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (table, column, old length, new length, nullable)
_COLUMNS = (
    ("producer_name_change_requests", "current_name", 100, 200, False),
    ("producer_name_change_requests", "requested_name", 100, 200, False),
    ("rescue_offers", "item_name", 120, 200, True),
    ("product_orders", "customer_name", 120, 200, False),
    ("product_order_repeats", "customer_name", 120, 200, False),
)


def upgrade() -> None:
    for table, column, old, new, nullable in _COLUMNS:
        op.alter_column(
            table,
            column,
            existing_type=sa.String(length=old),
            type_=sa.String(length=new),
            existing_nullable=nullable,
        )


def downgrade() -> None:
    for table, column, old, new, nullable in reversed(_COLUMNS):
        op.alter_column(
            table,
            column,
            existing_type=sa.String(length=new),
            type_=sa.String(length=old),
            existing_nullable=nullable,
        )
