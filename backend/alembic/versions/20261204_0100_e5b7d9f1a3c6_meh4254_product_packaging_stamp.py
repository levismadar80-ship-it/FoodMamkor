"""meh4254_product_packaging_stamp

Revision ID: e5b7d9f1a3c6
Revises: e5b8d2f4a6c1
Create Date: 2026-12-04 01:00:00.000000+00:00

MEH-4254: a factual kashrut line on a packed product — «על האריזה: בהשגחת X»,
with a photo of the stamp printed on the package. A product fact only: it
never feeds the business's kashrut badge (`producers.kashrut_badges`,
ADR-022) or the «כשרות מאומתת» filter, and the page never says «כשר» (חוק
איסור הונאה בכשרות, ס׳ 4(א), תקנה 5(ב)).

Three nullable columns on `products`:
  * packaging_supervisor     — the supervising body as printed on the package.
  * packaging_stamp_url      — the owner's photo of the stamp (Cloudinary).
  * packaging_stamp_status   — pending / approved / rejected (admin review in
    /admin/kashrut); NULL = nothing submitted. The public line shows only on
    'approved'. CHECK constraint holds the three values.

Expand-only per ADR-007: new nullable columns, no default, no backfill. The
previous container never reads them. No new table → EXPECTED_TABLES unchanged.

downgrade() drops the constraint and the columns; whatever owners submitted
since is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5b7d9f1a3c6"
down_revision: Union[str, None] = "e5b8d2f4a6c1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "products", sa.Column("packaging_supervisor", sa.Text(), nullable=True)
    )
    op.add_column(
        "products", sa.Column("packaging_stamp_url", sa.Text(), nullable=True)
    )
    op.add_column(
        "products",
        sa.Column("packaging_stamp_status", sa.String(length=10), nullable=True),
    )
    op.create_check_constraint(
        "products_packaging_stamp_status_check",
        "products",
        "packaging_stamp_status IN ('pending', 'approved', 'rejected')",
    )


def downgrade() -> None:
    op.drop_constraint(
        "products_packaging_stamp_status_check", "products", type_="check"
    )
    op.drop_column("products", "packaging_stamp_status")
    op.drop_column("products", "packaging_stamp_url")
    op.drop_column("products", "packaging_supervisor")
