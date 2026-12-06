"""pg_trgm + trigram indexes on products / producers / categories name

Revision ID: b7d3e9a1c5f2
Revises: f3a7c9e1b5d2
Create Date: 2026-12-06 14:00:00.000000+00:00

MEH-1665 (Sapir «מאשרת תעשה הכל», 06/12/2026, thread «Research food filters
for the site»): spelling correction for a search that found nothing
(«גבינע» → «גבינה»), app/services/spelling.py.

- CREATE EXTENSION pg_trgm: a trusted extension since PostgreSQL 13, so the
  app's own role may create it without superuser; it ships with the standard
  Postgres images (Railway, CI postgres:18).
- One GIN gin_trgm_ops index per searched name column. The correction query
  finds candidate words with `token <% name` (word_similarity), which these
  indexes serve.

Expand-only per ADR-007: an extension and three indexes, no column or data
change. The tables are small (hundreds of rows), so a plain CREATE INDEX holds
its lock for milliseconds; lock_timeout keeps a deploy from queueing behind a
long transaction anyway.

Downgrade drops the three indexes, then the extension (no CASCADE: if
anything else has come to depend on pg_trgm, the downgrade stops there instead
of dropping it). tests/test_alembic_roundtrip.py requires the downgrade to
leave the schema as it found it, pg_trgm's functions included.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7d3e9a1c5f2"
down_revision: Union[str, None] = "f3a7c9e1b5d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLES = ("products", "producers", "categories")


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    for table in _TABLES:
        op.create_index(
            f"ix_{table}_name_trgm",
            table,
            ["name"],
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        )
    # Every revision of one `alembic upgrade` shares a transaction (env.py):
    # put the timeout back so a later revision gets the default.
    # REUSES: 20261202_2130_e5b7c3d9a1f4_meh4182_content_reports.py:142
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table in _TABLES:
        op.drop_index(f"ix_{table}_name_trgm", table_name=table)
    op.execute("DROP EXTENSION IF EXISTS pg_trgm")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
