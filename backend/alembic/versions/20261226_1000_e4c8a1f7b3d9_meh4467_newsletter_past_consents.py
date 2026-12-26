"""the consent of someone who left the mailing list is kept as proof

Revision ID: e4c8a1f7b3d9
Revises: d9f2b6a4c8e1
Create Date: 2026-12-26 10:00:00.000000+00:00

MEH-4467. Unsubscribing deletes the newsletter_subscribers row, and with it the
only proof that she had agreed to the emails already sent (s. 30A). The proof
moves here instead, so nothing that picks recipients can read it.

Expand-only (ADR-007): one new, empty table; nothing existing changes.
Downgrade drops it and with it the proof.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e4c8a1f7b3d9"
down_revision: Union[str, None] = "d9f2b6a4c8e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "newsletter_past_consents"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=200), nullable=False),
        sa.Column("consent_version", sa.String(length=40), nullable=False),
        sa.Column("given_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=False),
        *(
            sa.Column(
                name,
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            )
            for name in ("created_at", "updated_at")
        ),
        sa.PrimaryKeyConstraint("id", name="pk_newsletter_past_consents"),
    )
    op.create_index("ix_newsletter_past_consents_email", TABLE, ["email"])
    op.create_index("ix_newsletter_past_consents_ended_at", TABLE, ["ended_at"])


def downgrade() -> None:
    op.drop_index("ix_newsletter_past_consents_ended_at", table_name=TABLE)
    op.drop_index("ix_newsletter_past_consents_email", table_name=TABLE)
    op.drop_table(TABLE)
