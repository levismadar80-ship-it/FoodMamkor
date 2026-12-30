"""where the last summary of a deleted page is sent again (MEH-3180)

Revision ID: f2c7a5e9d3b1
Revises: d6b1f8c4a7e2
Create Date: 2026-12-29 10:00:00.000000+00:00

- billing_last_letters: the address and the name for one last summary, while it
  may still have to be sent again. Deleted once the summary closes, was given
  up on, or after 90 days (services/billing_closing.py forget_addresses).

Expand-only (ADR-007): one new table, empty, and nothing else changes.

Downgrade drops it: a last summary that came back is then not sent again, and
is never charged.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f2c7a5e9d3b1"
down_revision: Union[str, None] = "d6b1f8c4a7e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "billing_last_letters",
        sa.Column("statement_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("business", sa.String(length=255), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["statement_id"],
            ["billing_statements.id"],
            name="fk_billing_last_letters_statement_id_billing_statements",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("statement_id", name="pk_billing_last_letters"),
    )


def downgrade() -> None:
    op.drop_table("billing_last_letters")
