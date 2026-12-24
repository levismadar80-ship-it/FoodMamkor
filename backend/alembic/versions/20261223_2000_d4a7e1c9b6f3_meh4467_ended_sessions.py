"""meh4467_ended_sessions

Revision ID: d4a7e1c9b6f3
Revises: b3f7d2a9c6e1
Create Date: 2026-12-23 20:00:00.000000+00:00

MEH-4467 (OWASP ASVS 5.0 V7.4.1): signing out ends the session on the server.
A row is one ended sign-in session: its random id and the date until which a
token of it could still be used. Nothing about a person is stored.

- id: the `sid` every token of the session carries.
- expires_at: 15 days after the sign-out, a day more than a token lives; the
  daily cleanup deletes the row after it.

Expand-only (ADR-007): a new table the previous container never reads.
downgrade() drops it; a copy of a signed-out session would then work again
until its own expiry, as it did before.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d4a7e1c9b6f3"
down_revision: Union[str, None] = "b3f7d2a9c6e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "ended_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_ended_sessions"),
    )
    op.create_index("ix_ended_sessions_expires_at", "ended_sessions", ["expires_at"])


def downgrade() -> None:
    op.drop_table("ended_sessions")
