"""an address change waits for the new address

Revision ID: e4a7c1f9b3d6
Revises: f7c1e5a8d3b2
Create Date: 2026-12-30 19:00:00.000000+00:00

MEH-4467. An account's address was replaced at once, before anyone proved the
new one, so a typing mistake moved the account to an address its owner cannot
read (Sapir, 30/12/2026). The wish now waits in these columns until the link
mailed to the new address is used. `email_changed_at` is the moment it was:
a bounce from before it is about the old address.

Expand-only (ADR-007): five nullable columns with no default. No row is
changed. No index: the token is looked up only by a rate-limited link.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e4a7c1f9b3d6"
down_revision: Union[str, None] = "f7c1e5a8d3b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("users", sa.Column("pending_email", sa.String(200), nullable=True))
    op.add_column(
        "users", sa.Column("pending_email_token", sa.String(64), nullable=True)
    )
    op.add_column(
        "users",
        sa.Column("pending_email_expires", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users", sa.Column("pending_email_version", sa.Integer(), nullable=True)
    )
    op.add_column(
        "users",
        sa.Column("email_changed_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "email_changed_at")
    op.drop_column("users", "pending_email_version")
    op.drop_column("users", "pending_email_expires")
    op.drop_column("users", "pending_email_token")
    op.drop_column("users", "pending_email")
