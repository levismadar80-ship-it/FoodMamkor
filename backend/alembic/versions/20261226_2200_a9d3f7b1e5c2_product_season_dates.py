"""product_season_dates

Revision ID: a9d3f7b1e5c2
Revises: d8b2f4a6c0e3
Create Date: 2026-12-26 22:00:00.000000+00:00

A business can sell a product for one season: a first and a last pickup day
(Israel calendar, both included). services/product_weekdays.py refuses an order
outside them, and a product whose last day has passed leaves the public page.

- products.available_from, products.available_until: DATE NULL, CHECK that the
  last day is not before the first (true when either is NULL).

Expand-only (ADR-007): two nullable columns with no default, so every existing
row reads NULL = no season and keeps today's behaviour; Postgres adds them
without rewriting the table. The previous container never reads them.

downgrade() drops both; every product is sold on any day again.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a9d3f7b1e5c2"
down_revision: Union[str, None] = "d8b2f4a6c0e3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("products", sa.Column("available_from", sa.Date(), nullable=True))
    op.add_column("products", sa.Column("available_until", sa.Date(), nullable=True))
    op.create_check_constraint(
        "products_season_dates_check",
        "products",
        "available_until >= available_from",
    )


def downgrade() -> None:
    op.drop_constraint("products_season_dates_check", "products", type_="check")
    op.drop_column("products", "available_until")
    op.drop_column("products", "available_from")
