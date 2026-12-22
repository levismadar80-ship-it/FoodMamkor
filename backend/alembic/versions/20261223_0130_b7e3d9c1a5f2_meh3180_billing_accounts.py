"""meh3180_billing_accounts

Revision ID: b7e3d9c1a5f2
Revises: e8d4b2a6f0c3
Create Date: 2026-12-23 01:30:00.000000+00:00

MEH-3180 stage 2: where billing keeps what it has to remember. Nothing writes
these tables yet and nothing is charged (`BILLING_PHASE` stays "launch").

Additive only (ADR-007 expand):

  - `billing_notices`: a written notice terms §11 requires, once per subject.
  - `billing_tracks`: the track a business chose, from when, and who agreed.
    One running track per business (partial unique index).
  - `billing_statements`: one row per business and month (unique), with the
    amounts it was computed from. CHECKs: the total is the sum of its parts,
    and nothing is due before the summary was sent.
  - `billing_adjustments`: a dispute, an objection, a refund or an admin's change.
  - `billing_state_changes`: the history of `business_billing.state`.
  - `billable_events.item_date` DATE NULL: the event's date when the booking
    was counted. A nullable column with no default is a metadata-only change.

Rows outlive the business, like the ledger (MEH-3208): `producer_id` is SET
NULL and `producer_ref` keeps the id. No card, bank account, email address or
payment provider's id is stored.

# DO NOT add a column here later — a new revision, Alembic only (MEH-267).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7e3d9c1a5f2"
down_revision: Union[str, None] = "e8d4b2a6f0c3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = (
    "billing_adjustments",
    "billing_tracks",
    "billing_statements",
    "billing_state_changes",
    "billing_notices",
)


def upgrade() -> None:
    op.create_table(
        "billing_notices",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("producer_id", sa.UUID(), nullable=True),
        sa.Column("producer_ref", sa.UUID(), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("about", sa.String(length=20), server_default="", nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.Column("price_list_version", sa.Integer(), nullable=False),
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
        sa.CheckConstraint(
            "kind IN ('start','joiner_end','price_change','unpaid')",
            name="ck_billing_notices_kind",
        ),
        sa.CheckConstraint(
            "(sent_at IS NULL) = (ends_on IS NULL)", name="ck_billing_notices_sent"
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_notices_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_notices")),
        sa.UniqueConstraint(
            "producer_id", "kind", "about", name="uq_billing_notices_once"
        ),
    )
    op.create_index(
        op.f("ix_billing_notices_producer_id"),
        "billing_notices",
        ["producer_id"],
        unique=False,
    )
    op.create_table(
        "billing_state_changes",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("producer_id", sa.UUID(), nullable=True),
        sa.Column("producer_ref", sa.UUID(), nullable=False),
        sa.Column("from_state", sa.String(length=12), nullable=False),
        sa.Column("to_state", sa.String(length=12), nullable=False),
        sa.Column("reason", sa.String(length=40), nullable=False),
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
        sa.CheckConstraint(
            "from_state IN ('launch','notice','active','page_only','unpaid') AND to_state IN ('launch','notice','active','page_only','unpaid') AND from_state <> to_state",
            name="ck_billing_state_changes_states",
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_state_changes_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_state_changes")),
    )
    op.create_index(
        op.f("ix_billing_state_changes_producer_id"),
        "billing_state_changes",
        ["producer_id"],
        unique=False,
    )
    op.create_index(
        "ix_billing_state_changes_ref_created",
        "billing_state_changes",
        ["producer_ref", "created_at"],
        unique=False,
    )
    op.create_table(
        "billing_statements",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("producer_id", sa.UUID(), nullable=True),
        sa.Column("producer_ref", sa.UUID(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column(
            "status", sa.String(length=12), server_default="draft", nullable=False
        ),
        sa.Column("price_list_version", sa.Integer(), nullable=False),
        sa.Column("bookings", sa.Integer(), nullable=False),
        sa.Column("value_agorot", sa.BigInteger(), nullable=False),
        sa.Column("threshold_agorot", sa.BigInteger(), nullable=False),
        sa.Column("commission_agorot", sa.BigInteger(), nullable=False),
        sa.Column("subscription_fee_agorot", sa.BigInteger(), nullable=False),
        sa.Column(
            "adjustment_agorot", sa.BigInteger(), server_default="0", nullable=False
        ),
        sa.Column("total_agorot", sa.BigInteger(), nullable=False),
        sa.Column(
            "uses_joiner_month", sa.Boolean(), server_default="false", nullable=False
        ),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("dispute_until", sa.Date(), nullable=True),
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
        sa.CheckConstraint(
            "(sent_at IS NULL) = (dispute_until IS NULL) AND (sent_at IS NOT NULL OR status IN ('draft','nothing_due'))",
            name="ck_billing_statements_sent",
        ),
        sa.CheckConstraint(
            "status IN ('draft','sent','due','paid','unpaid','nothing_due')",
            name="ck_billing_statements_status",
        ),
        sa.CheckConstraint(
            "EXTRACT(DAY FROM month) = 1", name="ck_billing_statements_first_day"
        ),
        sa.CheckConstraint(
            "bookings >= 0 AND value_agorot >= 0 AND threshold_agorot >= 0 AND commission_agorot >= 0 AND subscription_fee_agorot >= 0 AND total_agorot >= 0 AND (status <> 'nothing_due' OR total_agorot = 0)",
            name="ck_billing_statements_amounts",
        ),
        sa.CheckConstraint(
            "total_agorot = commission_agorot + subscription_fee_agorot + adjustment_agorot",
            name="ck_billing_statements_total",
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_statements_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_statements")),
        sa.UniqueConstraint("producer_id", "month", name="uq_billing_statements_month"),
    )
    op.create_index(
        op.f("ix_billing_statements_producer_id"),
        "billing_statements",
        ["producer_id"],
        unique=False,
    )
    op.create_table(
        "billing_adjustments",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("producer_id", sa.UUID(), nullable=True),
        sa.Column("producer_ref", sa.UUID(), nullable=False),
        sa.Column("statement_id", sa.UUID(), nullable=False),
        sa.Column("kind", sa.String(length=10), nullable=False),
        sa.Column(
            "status", sa.String(length=10), server_default="open", nullable=False
        ),
        sa.Column("billable_event_id", sa.UUID(), nullable=True),
        sa.Column("amount_agorot", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=True),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(
            "(status = 'open') = (answered_at IS NULL)",
            name="ck_billing_adjustments_answered",
        ),
        sa.CheckConstraint(
            "(kind = 'manual' OR amount_agorot <= 0) AND (kind <> 'dispute' OR billable_event_id IS NOT NULL)",
            name="ck_billing_adjustments_dispute",
        ),
        sa.CheckConstraint(
            "kind IN ('dispute','objection','refund','manual')",
            name="ck_billing_adjustments_kind",
        ),
        sa.CheckConstraint(
            "status IN ('open','accepted','rejected')",
            name="ck_billing_adjustments_status",
        ),
        sa.CheckConstraint(
            "char_length(reason) BETWEEN 1 AND 1000 AND (answer IS NULL OR char_length(answer) BETWEEN 1 AND 1000)",
            name="ck_billing_adjustments_text",
        ),
        sa.ForeignKeyConstraint(
            ["billable_event_id"],
            ["billable_events.id"],
            name=op.f("fk_billing_adjustments_billable_event_id_billable_events"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_adjustments_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["statement_id"],
            ["billing_statements.id"],
            name=op.f("fk_billing_adjustments_statement_id_billing_statements"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_adjustments")),
        sa.UniqueConstraint(
            "billable_event_id", "kind", name="uq_billing_adjustments_event_kind"
        ),
    )
    op.create_index(
        op.f("ix_billing_adjustments_producer_id"),
        "billing_adjustments",
        ["producer_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_billing_adjustments_statement_id"),
        "billing_adjustments",
        ["statement_id"],
        unique=False,
    )
    op.create_table(
        "billing_tracks",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("producer_id", sa.UUID(), nullable=True),
        sa.Column("producer_ref", sa.UUID(), nullable=False),
        sa.Column("track", sa.String(length=12), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_before", sa.Date(), nullable=True),
        sa.Column("price_list_version", sa.Integer(), nullable=False),
        sa.Column("chosen_by", sa.String(length=12), nullable=False),
        sa.Column("chosen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("chosen_by_user_id", sa.UUID(), nullable=True),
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
        sa.CheckConstraint(
            "chosen_by IN ('owner','admin','notice_ended')",
            name="ck_billing_tracks_chosen_by",
        ),
        sa.CheckConstraint(
            "track IN ('monthly','yearly','commission','page_only')",
            name="ck_billing_tracks_track",
        ),
        sa.CheckConstraint(
            "ends_before IS NULL OR ends_before >= starts_on",
            name="ck_billing_tracks_dates",
        ),
        sa.ForeignKeyConstraint(
            ["chosen_by_user_id"],
            ["users.id"],
            name=op.f("fk_billing_tracks_chosen_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["producer_id"],
            ["producers.id"],
            name=op.f("fk_billing_tracks_producer_id_producers"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_billing_tracks")),
    )
    op.create_index(
        op.f("ix_billing_tracks_chosen_by_user_id"),
        "billing_tracks",
        ["chosen_by_user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_billing_tracks_producer_id"),
        "billing_tracks",
        ["producer_id"],
        unique=False,
    )
    op.create_index(
        "ix_billing_tracks_ref_starts",
        "billing_tracks",
        ["producer_ref", "starts_on"],
        unique=False,
    )
    op.create_index(
        "uq_billing_tracks_one_open",
        "billing_tracks",
        ["producer_id"],
        unique=True,
        postgresql_where=sa.text("ends_before IS NULL"),
    )
    op.add_column("billable_events", sa.Column("item_date", sa.Date(), nullable=True))


def downgrade() -> None:
    # These rows are the proof behind a charge: refuse rather than delete them.
    bind = op.get_bind()
    for table in TABLES:
        if bind.execute(sa.text(f"SELECT 1 FROM {table} LIMIT 1")).first():  # noqa: S608 — the names above
            raise RuntimeError(f"MEH-3180: {table} has rows; not dropping it.")
    dated = "SELECT 1 FROM billable_events WHERE item_date IS NOT NULL LIMIT 1"
    if bind.execute(sa.text(dated)).first():
        raise RuntimeError("MEH-3180: billable_events.item_date has values.")
    op.drop_column("billable_events", "item_date")
    for table in TABLES:
        op.drop_table(table)
