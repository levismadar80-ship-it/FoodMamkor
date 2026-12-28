"""billing_receipts lists the documents issued to a business (MEH-3180)

Revision ID: d9f2b6a4c8e1
Revises: b7e2c9f4a1d6
Create Date: 2026-12-26 10:00:00.000000+00:00

One new table. A row is one document the receipts provider issued to a
business: a receipt on a payment, or the document on money returned. It holds
the number, the date, the sum and the link that opens the document, so the
business can find and download it on its billing page. The document itself stays
with the provider. The provider's own document id is unique, so a message that
arrives twice never adds a second row.

Expand-only (ADR-007): a new table, no backfill, nothing stored is rewritten.

Kept after the business is deleted, like the other billing tables:
`producer_id` goes NULL and `producer_ref` stays. Receipts are part of the
books, and those are kept seven years.

Downgrade drops the table: every row in it is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d9f2b6a4c8e1"
down_revision: Union[str, None] = "b7e2c9f4a1d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = "billing_receipts"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("producer_ref", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("statement_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("number", sa.String(40), nullable=False),
        sa.Column("issued_on", sa.Date(), nullable=False),
        sa.Column("amount_agorot", sa.BigInteger(), nullable=False),
        sa.Column("provider", sa.String(30), nullable=False),
        sa.Column("provider_document_id", sa.String(100), nullable=False),
        sa.Column("document_url", sa.String(1000), nullable=False),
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
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_receipts")),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_receipts_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["statement_id"],
            ["billing_statements.id"],
            name=op.f("fk_billing_receipts_statement_id_billing_statements"),
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "provider", "provider_document_id", name="uq_billing_receipts_document"
        ),
        sa.CheckConstraint(
            "kind IN ('receipt','refund')", name="ck_billing_receipts_kind"
        ),
        sa.CheckConstraint("amount_agorot > 0", name="ck_billing_receipts_amount"),
        sa.CheckConstraint(
            "document_url LIKE 'https://%'", name="ck_billing_receipts_url"
        ),
    )
    op.create_index(f"ix_{TABLE}_producer_id", TABLE, ["producer_id"])
    op.create_index(f"ix_{TABLE}_statement_id", TABLE, ["statement_id"])
    op.create_index(f"ix_{TABLE}_ref_issued", TABLE, ["producer_ref", "issued_on"])


def downgrade() -> None:
    op.drop_table(TABLE)
