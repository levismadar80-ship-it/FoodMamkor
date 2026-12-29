"""meh4872_search_query_city

Revision ID: a9d4f7c2e6b1
Revises: f1a6c3d8e2b5
Create Date: 2026-12-27 01:00:00.000000+00:00

MEH-4872. A search that found nothing says which food is missing; the city the
buyer had chosen says where. The admin list of such searches shows both.

Expand-only (ADR-007): one nullable column, no backfill, no constraint. The old
code never names it, so the deploy overlap is safe. Rows are deleted after 90
days as before. Downgrade drops the column.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a9d4f7c2e6b1"
down_revision: Union[str, None] = "f1a6c3d8e2b5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("search_queries", sa.Column("city", sa.String(80), nullable=True))


def downgrade() -> None:
    op.drop_column("search_queries", "city")
