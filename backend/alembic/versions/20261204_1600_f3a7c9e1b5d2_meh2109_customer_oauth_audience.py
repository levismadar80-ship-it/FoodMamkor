"""oauth_grants.audience + nullable producer_id; product_orders.via_app

Revision ID: f3a7c9e1b5d2
Revises: 4237a1d0c9e2
Create Date: 2026-12-04 16:00:00.000000+00:00

MEH-2109 step 2a (Sapir «מאשרת הכל», 04/12/2026): a customer connects Claude or
ChatGPT to her account to order from a business inside the chat.

- oauth_grants.audience: 'owner' (the existing owner MCP, every row today) or
  'customer'. Server default 'owner', so existing rows and the code already
  deployed keep working unchanged.
- oauth_grants.producer_id becomes nullable: a customer grant names no
  business. A CHECK keeps the pairing: owner ⇔ a business.
- An index on (user_id, audience): the customer's per-user connection cap.
- product_orders.via_app: the app's name on an order sent from a chat, NULL
  otherwise.

Expand-only per ADR-007: one added column with a default, one added nullable
column, one constraint relaxed (NOT NULL dropped) and two CHECKs that every
existing row already passes (all rows are 'owner' with a producer_id).

Downgrade deletes customer grants first (they would break NOT NULL), then
reverses the rest. Connected customers would have to connect again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f3a7c9e1b5d2"
down_revision: Union[str, None] = "4237a1d0c9e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # product_orders is a hot table: wait at most 5 s for its lock rather than
    # queue order traffic behind a long transaction (REUSES:
    # 20261202_2130_e5b7c3d9a1f4_meh4182_content_reports.py).
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "oauth_grants",
        sa.Column(
            "audience",
            sa.String(length=10),
            nullable=False,
            server_default=sa.text("'owner'"),
        ),
    )
    op.alter_column("oauth_grants", "producer_id", nullable=True)
    op.create_check_constraint(
        "oauth_grants_audience_check",
        "oauth_grants",
        "audience IN ('owner', 'customer')",
    )
    op.create_check_constraint(
        "oauth_grants_audience_producer_check",
        "oauth_grants",
        "(audience = 'owner') = (producer_id IS NOT NULL)",
    )
    op.create_index(
        "ix_oauth_grants_user_id_audience", "oauth_grants", ["user_id", "audience"]
    )
    op.add_column(
        "product_orders", sa.Column("via_app", sa.String(length=200), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("product_orders", "via_app")
    op.drop_index("ix_oauth_grants_user_id_audience", table_name="oauth_grants")
    op.drop_constraint(
        "oauth_grants_audience_producer_check", "oauth_grants", type_="check"
    )
    op.drop_constraint("oauth_grants_audience_check", "oauth_grants", type_="check")
    op.execute("DELETE FROM oauth_grants WHERE audience = 'customer'")
    op.alter_column("oauth_grants", "producer_id", nullable=False)
    op.drop_column("oauth_grants", "audience")
