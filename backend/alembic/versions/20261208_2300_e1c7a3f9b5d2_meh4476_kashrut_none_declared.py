"""producers.kashrut_none_declared_at: «בלי תעודת כשרות», the owner's own say

Revision ID: e1c7a3f9b5d2
Revises: 9b2bfd743731 (re-chained in train 2: was fc48a0f70c23)
Create Date: 2026-12-08 23:00:00.000000+00:00

MEH-4476 (Sapir 08/12/2026, option 2 + wording «בלי תעודת כשרות»): a business
without a kashrut certificate can say so on its dashboard. It is never shown
as a tag on the business page; it feeds only the «בלי תעודת כשרות» filter and
the chat / AI-app answer. Only the owner sets it (PUT
/producers/me/kashrut-none); admin, drafts and imports never do. NULL = the
owner did not say (every existing row), which is in neither filter.

Expand-only per ADR-007: one nullable column, no default, no backfill.
Downgrade drops the column; the declarations are lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e1c7a3f9b5d2"
down_revision: Union[str, None] = "9b2bfd743731"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # REUSES: 20261206_1800_c4e8a2f6b1d9_meh4367_kashrut_dairy.py
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "producers",
        sa.Column("kashrut_none_declared_at", sa.DateTime(), nullable=True),
    )
    op.execute("SET LOCAL lock_timeout TO DEFAULT")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.drop_column("producers", "kashrut_none_declared_at")
    op.execute("SET LOCAL lock_timeout TO DEFAULT")
