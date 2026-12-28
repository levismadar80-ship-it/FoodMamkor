"""billing_receipt_details keeps who a receipt is for (MEH-3180)

Revision ID: c4e7a1d9b3f6
Revises: f3b8d1c6e4a7
Create Date: 2026-12-24 21:00:00.000000+00:00

One new table. A row holds the registered name a receipt is made out to, the
address it is emailed to, and the business's consent to an emailed receipt:
when, by which account, and the version of the wording it was shown. A change
closes the row (`replaced_at`) and opens a new one, so an older consent stays
readable. One open row per business.

Expand-only (ADR-007): a new table, no backfill, nothing stored is rewritten.
EXPECTED_TABLES +1 where the CI drift gate keeps the list.

Kept after the business is deleted, like the other billing tables:
`producer_id` goes NULL and `producer_ref` stays. Consent to an emailed receipt
is part of the books, and those are kept seven years.

Downgrade drops the table: every name, address and consent in it is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c4e7a1d9b3f6"
down_revision: Union[str, None] = "f3b8d1c6e4a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "billing_receipt_details"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("producer_ref", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payer_name", sa.String(200), nullable=False),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("consent_version", sa.String(20), nullable=False),
        sa.Column("consented_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consented_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("replaced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_receipt_details")),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_receipt_details_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["consented_by_user_id"],
            ["users.id"],
            name=op.f("fk_billing_receipt_details_consented_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.CheckConstraint(
            "replaced_at IS NULL OR replaced_at >= consented_at",
            name="ck_billing_receipt_details_dates",
        ),
    )
    op.create_index(f"ix_{TABLE}_producer_id", TABLE, ["producer_id"])
    op.create_index(f"ix_{TABLE}_producer_ref", TABLE, ["producer_ref"])
    op.create_index(f"ix_{TABLE}_consented_by_user_id", TABLE, ["consented_by_user_id"])
    op.create_index(
        "uq_billing_receipt_details_one_open",
        TABLE,
        ["producer_id"],
        unique=True,
        postgresql_where=sa.text("replaced_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_table(TABLE)
