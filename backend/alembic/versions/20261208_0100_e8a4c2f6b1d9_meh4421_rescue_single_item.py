"""meh4421_rescue_single_item

Revision ID: e8a4c2f6b1d9
Revises: e5b1a7c3d9f4
Create Date: 2026-12-08 01:00:00.000000+00:00

MEH-4421 — «התפנה היום»: a business can post one named item (a cancelled
cake, six loaves left at closing) beside its surprise bag, with a reason tag
from a closed list. An item is the same rescue offer with a name; the
reservation, codes, reviews and reminders are unchanged.

Expand-only per ADR-007: five nullable columns with no default
(metadata-only on Postgres, no backfill: every existing row is a bag, which
NULL says), one FK to products with ON DELETE SET NULL (item_name keeps the
snapshot the buyer saw), a partial index so a product delete does not
seq-scan rescue_offers, and two CHECKs:
  * reason only from RESCUE_REASONS (app/models/rescue.py);
  * product_id IS NULL OR item_name IS NOT NULL.
The previous container never names these columns, so it keeps inserting bags.
No new table → EXPECTED_TABLES unchanged.

Reviewed before Sapir by Fable (08/12, plan in project files
ready-today/single-item-plan.md): OK with changes, all applied here.

downgrade() drops the constraints, index and columns; any item posted since
reads as a bag afterwards (its name, reason and photo are lost).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e8a4c2f6b1d9"
down_revision: Union[str, None] = "e5b1a7c3d9f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # The FK also locks products; fail fast rather than queue behind traffic.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "rescue_offers",
        sa.Column("product_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "rescue_offers", sa.Column("item_name", sa.String(120), nullable=True)
    )
    op.add_column(
        "rescue_offers", sa.Column("item_description", sa.String(200), nullable=True)
    )
    op.add_column(
        "rescue_offers", sa.Column("item_image_url", sa.Text(), nullable=True)
    )
    op.add_column("rescue_offers", sa.Column("reason", sa.String(20), nullable=True))
    op.create_foreign_key(
        "rescue_offers_product_id_fkey",
        "rescue_offers",
        "products",
        ["product_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_rescue_offers_product_id",
        "rescue_offers",
        ["product_id"],
        postgresql_where=sa.text("product_id IS NOT NULL"),
    )
    op.create_check_constraint(
        "rescue_offers_reason_check",
        "rescue_offers",
        "reason IS NULL OR reason IN ('cancelled_order', 'leftover', 'made_extra')",
    )
    op.create_check_constraint(
        "rescue_offers_item_product_check",
        "rescue_offers",
        "product_id IS NULL OR item_name IS NOT NULL",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_constraint(
        "rescue_offers_item_product_check", "rescue_offers", type_="check"
    )
    op.drop_constraint("rescue_offers_reason_check", "rescue_offers", type_="check")
    op.drop_index("ix_rescue_offers_product_id", table_name="rescue_offers")
    op.drop_constraint(
        "rescue_offers_product_id_fkey", "rescue_offers", type_="foreignkey"
    )
    op.drop_column("rescue_offers", "reason")
    op.drop_column("rescue_offers", "item_image_url")
    op.drop_column("rescue_offers", "item_description")
    op.drop_column("rescue_offers", "item_name")
    op.drop_column("rescue_offers", "product_id")
