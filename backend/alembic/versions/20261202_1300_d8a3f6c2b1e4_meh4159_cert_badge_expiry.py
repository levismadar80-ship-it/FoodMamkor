"""meh4159_cert_badge_expiry

Revision ID: d8a3f6c2b1e4
Revises: c4f2a8d6e1b9
Create Date: 2026-12-02 13:00:00.000000+00:00

MEH-4159: certificate badges (organic, olive-oil lab test, Olive Board mark)
ride on the kashrut request table, but each certificate has its own expiry,
while kashrut keeps the business's one `producers.kashrut_expires_at`. The
expiry printed on an approved certificate is stored on its request row.

Expand-only per ADR-007: one nullable column, no backfill. Existing kashrut
rows stay NULL and the code keeps reading their expiry from `producers`. The
old code never reads the column, so the deploy overlap is safe.

Downgrade drops the column; the certificate badges it dated stop showing
until the column returns (the request rows themselves stay).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d8a3f6c2b1e4"
down_revision: Union[str, None] = "c4f2a8d6e1b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "kashrut_badge_requests",
        sa.Column("expires_on", sa.Date(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("kashrut_badge_requests", "expires_on")
