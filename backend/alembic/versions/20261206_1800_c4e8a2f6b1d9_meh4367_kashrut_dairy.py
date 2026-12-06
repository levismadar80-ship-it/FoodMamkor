"""producers.kashrut_dairy: dairy / meat / parve

Revision ID: c4e8a2f6b1d9
Revises: b7d3e9a1c5f2
Create Date: 2026-12-06 18:00:00.000000+00:00

MEH-4367 (Sapir «מאשרת תעשה הכל», 06/12/2026): «חלבי · בשרי · פרווה». The
business declares it on its dashboard («המטבח שלכם»); it is shown and
filtered only next to admin-verified kashrut.

Expand-only per ADR-007: one nullable column (NULL = not said, every existing
row) and a CHECK that every existing row passes (NULL passes a CHECK).

Downgrade drops the column; the declarations are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4e8a2f6b1d9"
down_revision: Union[str, None] = "b7d3e9a1c5f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261204_1600_f3a7c9e1b5d2_meh2109_customer_oauth_audience.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers", sa.Column("kashrut_dairy", sa.String(length=5), nullable=True)
    )
    op.create_check_constraint(
        "producers_kashrut_dairy_check",
        "producers",
        "kashrut_dairy IN ('dairy', 'meat', 'parve')",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint("producers_kashrut_dairy_check", "producers", type_="check")
    op.drop_column("producers", "kashrut_dairy")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
