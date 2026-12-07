"""producers.search_embedding + search_embedding_hash (meaning-based search)

Revision ID: c4e8a2f6b913
Revises: c4e8a2f6b1d9
Create Date: 2026-12-06 14:00:00.000000+00:00

MEH-4369 (Sapir 6/12/2026, «בלי מעבר, חינם»): a search that matches no word
falls back to meaning. Each business keeps one 256-float embedding of its
search document and the hash of the text it was made from
(services/semantic_search.py). JSON, not pgvector: Railway's stock Postgres
has no pgvector, and at hundreds of rows the compare runs in Python.

Expand-only per ADR-007: two nullable columns, no default, no backfill. The
scheduler fills them; until it does (or with no GEMINI_API_KEY) they stay NULL
and search behaves exactly as before. Downgrade drops both; nothing else reads
them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4e8a2f6b913"
down_revision: Union[str, None] = "c4e8a2f6b1d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # producers is read on every page: wait at most 5 s for its lock rather
    # than queue traffic (REUSES: 20261204_1600_f3a7c9e1b5d2_meh2109_customer_oauth_audience.py).
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("producers", sa.Column("search_embedding", sa.JSON(), nullable=True))
    op.add_column(
        "producers",
        sa.Column("search_embedding_hash", sa.String(length=64), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("producers", "search_embedding_hash")
    op.drop_column("producers", "search_embedding")
