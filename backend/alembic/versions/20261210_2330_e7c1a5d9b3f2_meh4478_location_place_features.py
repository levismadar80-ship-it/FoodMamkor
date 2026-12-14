"""producer_locations.place_features: what a visitor finds at the place

Revision ID: e7c1a5d9b3f2
Revises: d4b8e2f6a1c3
Create Date: 2026-12-10 23:30:00.000000+00:00

MEH-4478 (Sapir 08/12 accessibility, widened 10/12 «מאשרת» in the research
«מה לאמץ מפרופיל העסק של גוגל», item 1): the business declares, per place
people can come to, a closed list of features — seating, takeaway, outdoor
seating, kids, dogs, and three accessibility features — the way Google
Business Profile shows place attributes. The closed list lives in
app.constants.PLACE_FEATURES and is enforced by the API schema, not here, so a
later key needs no migration.

Expand-only per ADR-007: one nullable text-array column, no backfill, no index
(read with the row). NULL / [] = nothing declared; the page shows nothing.

Downgrade drops the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e7c1a5d9b3f2"
down_revision: Union[str, None] = "d4b8e2f6a1c3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261208_0100_fc48a0f70c23_meh4422_catalog_sync.py (lock_timeout)
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producer_locations",
        sa.Column("place_features", postgresql.ARRAY(sa.String(length=30)), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.drop_column("producer_locations", "place_features")
