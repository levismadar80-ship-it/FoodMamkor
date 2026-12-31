"""the running account of a business, and its bills (MEH-3180)

Revision ID: c3a9e5d7b2f4
Revises: b8d4f2a6c1e9
Create Date: 2026-12-29 08:00:00.000000+00:00

Two new tables:

- billing_payment_requests: one bill, what a business is asked to pay and by
  when. One is open at a time.
- billing_account_entries: every charge, payment, credit and reversal, one row
  each. What a business owes is their sum.

No row holds a card, an account number or a person's name.

Expand-only (ADR-007): two new tables, no backfill, nothing stored is
rewritten. Kept after the business is deleted, like the other billing tables:
`producer_id` goes NULL and `producer_ref` stays.

Downgrade drops both tables: every row in them is lost.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c3a9e5d7b2f4"
down_revision: Union[str, None] = "b8d4f2a6c1e9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

REQUESTS = "billing_payment_requests"
ENTRIES = "billing_account_entries"


def upgrade() -> None:
    op.create_table(
        REQUESTS,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("producer_ref", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("statement_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="open"),
        sa.Column("amount_agorot", sa.BigInteger(), nullable=False),
        sa.Column("charged_through_agorot", sa.BigInteger(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("due_on", sa.Date(), nullable=True),
        sa.Column("reminded_on", sa.Date(), nullable=True),
        sa.Column("resend_email_id", sa.String(64), nullable=True),
        sa.Column("reminder_email_id", sa.String(64), nullable=True),
        sa.Column("undelivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("bounces", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("provider", sa.String(20), nullable=True),
        sa.Column("provider_ref", sa.String(120), nullable=True),
        sa.Column("pay_url", sa.String(500), nullable=True),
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
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_payment_requests")),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_payment_requests_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["statement_id"],
            ["billing_statements.id"],
            name=op.f("fk_billing_payment_requests_statement_id_billing_statements"),
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "status IN ('open','paid','cancelled')",
            name="ck_billing_payment_requests_status",
        ),
        sa.CheckConstraint(
            "amount_agorot > 0 AND charged_through_agorot >= amount_agorot",
            name="ck_billing_payment_requests_amounts",
        ),
        sa.CheckConstraint(
            "(sent_at IS NULL) = (due_on IS NULL)"
            " AND (reminded_on IS NULL OR reminded_on > due_on)",
            name="ck_billing_payment_requests_days",
        ),
    )
    op.create_index(f"ix_{REQUESTS}_producer_id", REQUESTS, ["producer_id"])
    op.create_index(f"ix_{REQUESTS}_statement_id", REQUESTS, ["statement_id"])
    op.create_index(
        f"uq_{REQUESTS}_one_open",
        REQUESTS,
        ["producer_ref"],
        unique=True,
        postgresql_where=sa.text("status = 'open'"),
    )

    op.create_table(
        ENTRIES,
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("producer_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("producer_ref", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("source", sa.String(120), nullable=False),
        sa.Column("amount_agorot", sa.BigInteger(), nullable=False),
        sa.Column("happened_on", sa.Date(), nullable=False),
        sa.Column("request_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("way", sa.String(20), nullable=True),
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
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_account_entries")),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_account_entries_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["request_id"],
            ["billing_payment_requests.id"],
            name=op.f("fk_billing_account_entries_request_id_billing_payment_requests"),
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint("kind", "source", name="uq_billing_account_entries_source"),
        sa.CheckConstraint(
            "kind IN ('charge','payment','credit','reversal')",
            name="ck_billing_account_entries_kind",
        ),
        sa.CheckConstraint(
            "CASE WHEN kind IN ('charge','reversal') THEN amount_agorot > 0"
            " ELSE amount_agorot < 0 END",
            name="ck_billing_account_entries_amount",
        ),
        sa.CheckConstraint(
            "(kind = 'payment') = (way IS NOT NULL)",
            name="ck_billing_account_entries_way",
        ),
    )
    op.create_index(f"ix_{ENTRIES}_producer_id", ENTRIES, ["producer_id"])
    op.create_index(f"ix_{ENTRIES}_request_id", ENTRIES, ["request_id"])
    op.create_index(f"ix_{ENTRIES}_ref", ENTRIES, ["producer_ref"])


def downgrade() -> None:
    op.drop_table(ENTRIES)
    op.drop_table(REQUESTS)
