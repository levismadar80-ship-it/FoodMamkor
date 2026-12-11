"""producers.testimonial_images — customer-praise screenshots (MEH-4271)

Revision ID: f1a3c5e7b9d2
Revises: fc48a0f70c23
Create Date: 2026-12-04 12:00:00.000000+00:00

MEH-4271 chunk 1 (Sapir 04/12/2026): a business may upload up to 10 screenshots
of customer praise (WhatsApp, Facebook). Shown under «עליי», labelled as chosen
by the business and not verified by us; never a review, never in the rating.

Shape: ordered [{id, url, status, created_at}], status ∈ pending / approved /
rejected; at most MAX_TESTIMONIAL_IMAGES (limits.py). Only `approved` entries
are ever public; an admin moves pending → approved / rejected.

A column, not a table: a table moves EXPECTED_TABLES in
.github/workflows/pr-checks.yml, which a session cannot edit (security.md).
Same pattern as product_groups / delivery_zones.

Expand-only per ADR-007: one nullable column no old code reads, no backfill.
Downgrade drops the column and every uploaded screenshot reference with it.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "f1a3c5e7b9d2"
down_revision: Union[str, None] = "fc48a0f70c23"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "producers",
        sa.Column("testimonial_images", postgresql.JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("producers", "testimonial_images")
