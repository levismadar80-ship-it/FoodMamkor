"""a drink above 15.5% alcohol has its own warning

Revision ID: f7c1e5a8d3b2
Revises: b8d2f6a4c1e7
Create Date: 2026-12-30 15:00:00.000000+00:00

MEH-3218. The law asks for one warning text up to 15.5% alcohol and another
above it, so a product marked as a drink also says which side it is on.

Expand-only (ADR-007): one column with a constant default, no index and no
foreign key. No row is changed: every stored product reads false.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f7c1e5a8d3b2"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "products",
        sa.Column(
            "alcohol_strong",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )


def downgrade() -> None:
    op.drop_column("products", "alcohol_strong")
