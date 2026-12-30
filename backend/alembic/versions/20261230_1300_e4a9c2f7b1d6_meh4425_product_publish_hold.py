"""a synced draft remembers why it waits for the admin

Revision ID: e4a9c2f7b1d6
Revises: b8d2f6a4c1e7
Create Date: 2026-12-30 13:00:00.000000+00:00

MEH-4425. New products from a sheet go live once the AI approves them. A text
the AI did not approve must not be asked about again on every read of the
sheet, and a product whose unit was not understood must not go live with a
wrong price unit; both need a place to be remembered.

Expand-only (ADR-007): one nullable column with no default, no foreign key and
no index. No row is changed: an older draft has no hold and is read once.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e4a9c2f7b1d6"
down_revision: Union[str, None] = "b8d2f6a4c1e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("products", sa.Column("publish_hold", sa.String(80), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "publish_hold")
