"""meh4073_order_line_note

Revision ID: b6d1e4f8a2c7
Revises: 253d84bdd6cf
Create Date: 2026-12-01 01:00:00.000000+00:00

MEH-4073: the buyer writes a short note on one dish («בלי כוסברה»), and the
business sees it under that line.

- product_order_items.note: VARCHAR(140) NULL.

Expand-only (ADR-007): a nullable column with no default (Postgres adds it
without rewriting the table). The previous container never reads it. No new
table, so EXPECTED_TABLES is unchanged.

downgrade() removes the column, and with it every line note.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b6d1e4f8a2c7"
down_revision: Union[str, None] = "253d84bdd6cf"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "product_order_items", sa.Column("note", sa.String(140), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("product_order_items", "note")
