"""refunds a business reports, and the day it joined (MEH-3180)

Revision ID: d6b1f8c4a7e2
Revises: c3a9e5d7b2f4
Create Date: 2026-12-29 09:00:00.000000+00:00

- billable_events.refunded_agorot: what the business gave back to the customer.
  0 on every row there is, which is what they mean today.
- billing_adjustments.refunded_agorot: the same sum on the business's report,
  before it is answered. NULL = the report is about the booking itself.
- producers.owner_joined_on: the first day a page the admin prepared had an
  owner. NULL = read created_at, as today.
- billable_events.held_at: when the owner changed the day or the hour of an
  item that had started. NULL = nobody did.
- billing_adjustments: «a booking is reported once» becomes «once, unless the
  report was refused». Looser than before, so every row there is fits it.

Expand-only (ADR-007): nullable columns, and one with a constant default,
which Postgres 16 adds without rewriting the table. No backfill. The new checks
hold on every existing row by those defaults. They are validated in the same
transaction, so writes to the two billing tables wait for the scan; billing is
off and both are small. The new unique index is built before the old constraint
goes.

Downgrade drops the four columns: reported refunds, joining days and the marks
of held items are lost. It fails, and changes nothing, if a booking has two
reports by then: the old rule cannot hold them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d6b1f8c4a7e2"
down_revision: Union[str, None] = "c3a9e5d7b2f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ONCE = "uq_billing_adjustments_event_kind"
CHECKS = (
    (
        "billable_events",
        "ck_billable_events_refunded",
        "refunded_agorot BETWEEN 0 AND base_amount_agorot",
    ),
    (
        "billing_adjustments",
        "ck_billing_adjustments_refunded",
        "refunded_agorot IS NULL OR (refunded_agorot > 0 AND kind = 'dispute')",
    ),
)


def upgrade() -> None:
    op.add_column(
        "billable_events",
        sa.Column(
            "refunded_agorot", sa.BigInteger(), nullable=False, server_default="0"
        ),
    )
    op.add_column(
        "billing_adjustments",
        sa.Column("refunded_agorot", sa.BigInteger(), nullable=True),
    )
    op.add_column("producers", sa.Column("owner_joined_on", sa.Date(), nullable=True))
    op.add_column(
        "billable_events",
        sa.Column("held_at", sa.DateTime(timezone=True), nullable=True),
    )
    for table, name, rule in CHECKS:
        op.create_check_constraint(name, table, rule, postgresql_not_valid=True)
        op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {name}")
    # squawk-ok: require-concurrent-index-creation — the table is empty until
    # billing starts, and the old rule may not go before the new one stands.
    op.create_index(
        f"{ONCE}_live",
        "billing_adjustments",
        ["billable_event_id", "kind"],
        unique=True,
        postgresql_where=sa.text("status <> 'rejected'"),
    )
    op.create_index(
        "ix_billing_adjustments_event", "billing_adjustments", ["billable_event_id"]
    )
    op.drop_constraint(ONCE, "billing_adjustments", type_="unique")


def downgrade() -> None:
    op.create_unique_constraint(
        ONCE, "billing_adjustments", ["billable_event_id", "kind"]
    )
    op.drop_index("ix_billing_adjustments_event", table_name="billing_adjustments")
    op.drop_index(f"{ONCE}_live", table_name="billing_adjustments")
    op.drop_column("billable_events", "held_at")
    op.drop_column("producers", "owner_joined_on")
    for table, name, _ in CHECKS:
        op.drop_constraint(name, table, type_="check")
        op.drop_column(table, "refunded_agorot")
