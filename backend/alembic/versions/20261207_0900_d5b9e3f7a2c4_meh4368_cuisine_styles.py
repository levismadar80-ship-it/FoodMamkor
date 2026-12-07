"""producers.cuisine_styles: «סגנון מטבח», up to three

Revision ID: d5b9e3f7a2c4
Revises: c4e8a2f6b1d9
Create Date: 2026-12-07 09:00:00.000000+00:00

MEH-4368 (Sapir «מאשרת תעשה הכל», 06/12/2026): a prepared-food business
declares up to three cuisine styles from the closed list in
app/cuisine_styles.py, and /producers filters by them (?cuisine=).

An array column on producers, like delivery_cities and partner_stores, not a
table of its own: the cap is one CHECK (a table would need a limits.py cap and
a new EXPECTED_TABLES count), and the filter is one overlap, no join. No CHECK
on the values: the registry owns them, so a new style needs no migration.

Expand-only per ADR-007: NOT NULL with a server default of '{}', so every
existing row gets an empty list and old code that never names the column keeps
inserting; the CHECK passes on every existing row (cardinality('{}') = 0).

Downgrade drops the column; the declarations are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "d5b9e3f7a2c4"
down_revision: Union[str, None] = "c4e8a2f6b1d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261206_1800_c4e8a2f6b1d9_meh4367_kashrut_dairy.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column(
            "cuisine_styles",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::text[]"),
        ),
    )
    op.create_check_constraint(
        "producer_cuisine_styles_cap",
        "producers",
        "cardinality(cuisine_styles) <= 3",
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_constraint("producer_cuisine_styles_cap", "producers", type_="check")
    op.drop_column("producers", "cuisine_styles")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
