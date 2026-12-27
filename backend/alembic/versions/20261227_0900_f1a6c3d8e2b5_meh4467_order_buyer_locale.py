"""an order remembers the language of the site it was sent from

Revision ID: f1a6c3d8e2b5
Revises: f2d6b9e4a1c7
Create Date: 2026-12-27 09:00:00.000000+00:00

MEH-4467. A buyer who orders on the English site got her order emails in
Hebrew, because nothing on the order said which site she used.
product_orders.buyer_locale: a language code ('en'); the CHECK holds its shape
and not the list, so a new language needs no migration. NULL reads as Hebrew, so every
stored order keeps its emails as they are.

Expand-only (ADR-007): a nullable column with no default, and a CHECK that
every stored row passes (all NULL). No row is changed.
Downgrade drops both; the emails are Hebrew again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f1a6c3d8e2b5"
down_revision: Union[str, None] = "f2d6b9e4a1c7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CHECK = "product_orders_buyer_locale_check"


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "product_orders",
        sa.Column("buyer_locale", sa.String(length=2), nullable=True),
    )
    op.create_check_constraint(
        CHECK,
        "product_orders",
        "buyer_locale ~ '^[a-z]{2}$'",
        postgresql_not_valid=True,
    )
    op.execute(f"ALTER TABLE product_orders VALIDATE CONSTRAINT {CHECK}")


def downgrade() -> None:
    op.drop_constraint(CHECK, "product_orders", type_="check")
    op.drop_column("product_orders", "buyer_locale")
