"""meh3457_import_consent

Revision ID: f3a8c1d5e7b9
Revises: e5c1a7f3b9d4
Create Date: 2026-12-21 11:00:00.000000+00:00

MEH-3457 (Sapir 21/12/2026, decision card «Save it, in a follow-up PR»): the
signup opener asks the owner to confirm that the business and the content she
imports from her site or menu are hers. This keeps that confirmation on the
business:

  - `import_consented_at`  TIMESTAMPTZ, nullable: when she ticked the box.
  - `import_source_url`    VARCHAR(500), nullable: the link she imported from
                           (NULL for a photo or PDF of the menu).

Both NULL = she did not import. Expand-only per ADR-007: two additive nullable
columns, no default, no backfill, no lock beyond the brief ADD COLUMN.

# DO NOT tighten to NOT NULL: most businesses sign up without an import.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f3a8c1d5e7b9"
down_revision: Union[str, None] = "e5c1a7f3b9d4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "producers",
        sa.Column("import_consented_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "producers",
        sa.Column("import_source_url", sa.String(length=500), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("producers", "import_source_url")
    op.drop_column("producers", "import_consented_at")
