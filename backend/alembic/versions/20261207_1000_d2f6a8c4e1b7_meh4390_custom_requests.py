"""custom order requests: product_orders.is_custom/guests/inspiration_image_url,
producer_order_settings.custom_requests/custom_lead_days

Revision ID: d2f6a8c4e1b7
Revises: c4e8a2f6b913
Create Date: 2026-12-07 10:00:00.000000+00:00

MEH-4390 (parent MEH-4389; Sapir 07/12/2026 09:59 «מאשרת מה שתחליט תמשיך
לסיים את המשימות», after the plan reviewed by Fable). A buyer asks a business
for something off the menu: a day, how many guests, free text (in `note`), an
optional photo. The business answers with a price through a proposal the
buyer accepts. No new table and no new status: the order machine, phone proof,
caps, sweeper and messages already key on product_orders.

Expand-only per ADR-007: three product_orders columns (a boolean with a server
default, two nullable) and two settings columns with server defaults. Every
existing row passes both new CHECKs (is_custom false, guests NULL; lead days 3).

Downgrade drops the five columns and the two CHECKs; custom requests lose
their guests and photo and read as ordinary orders.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d2f6a8c4e1b7"
down_revision: Union[str, None] = "c4e8a2f6b913"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261206_1800_c4e8a2f6b1d9_meh4367_kashrut_dairy.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "product_orders",
        sa.Column(
            "is_custom", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
    )
    op.add_column("product_orders", sa.Column("guests", sa.SmallInteger(), nullable=True))
    op.add_column(
        "product_orders",
        sa.Column("inspiration_image_url", sa.String(length=500), nullable=True),
    )
    op.create_check_constraint(
        "product_orders_custom_guests_check",
        "product_orders",
        "(is_custom AND guests IS NOT NULL AND guests BETWEEN 1 AND 500) OR (NOT is_custom AND guests IS NULL)",
    )
    op.add_column(
        "producer_order_settings",
        sa.Column(
            "custom_requests",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "producer_order_settings",
        sa.Column(
            "custom_lead_days",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("3"),
        ),
    )
    op.create_check_constraint(
        "producer_order_settings_custom_lead_days_check",
        "producer_order_settings",
        "custom_lead_days >= 1 AND custom_lead_days <= 30",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint(
        "producer_order_settings_custom_lead_days_check",
        "producer_order_settings",
        type_="check",
    )
    op.drop_column("producer_order_settings", "custom_lead_days")
    op.drop_column("producer_order_settings", "custom_requests")
    op.drop_constraint("product_orders_custom_guests_check", "product_orders", type_="check")
    op.drop_column("product_orders", "inspiration_image_url")
    op.drop_column("product_orders", "guests")
    op.drop_column("product_orders", "is_custom")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
