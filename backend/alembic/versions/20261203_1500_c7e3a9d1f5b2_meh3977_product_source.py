"""product source («מתוצרת»)

Revision ID: c7e3a9d1f5b2
Revises: a4c2e8f1b6d3
Create Date: 2026-12-03 15:00:00.000000+00:00

MEH-3977 (Sapir 03/12/2026): when a shop sells another business's product,
the product names that business — picked from businesses on the site — and
its page links there. Pri Teva's eggs come from Ilan Halulan.

Expand-only per ADR-007: one nullable column, no default, so Postgres adds it
without a table rewrite; a FK to producers with ON DELETE SET NULL (the source
leaving the site never removes the shop's product); an index for the FK, so
deleting a business does not scan products. Old code never names the column.

Downgrade drops the index, the FK and the column; every «מתוצרת» link is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "c7e3a9d1f5b2"
down_revision: Union[str, None] = "a4c2e8f1b6d3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "products",
        sa.Column("source_producer_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "products_source_producer_id_fkey",
        "products",
        "producers",
        ["source_producer_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        op.f("ix_products_source_producer_id"), "products", ["source_producer_id"]
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_products_source_producer_id"), table_name="products")
    op.drop_constraint(
        "products_source_producer_id_fkey", "products", type_="foreignkey"
    )
    op.drop_column("products", "source_producer_id")
