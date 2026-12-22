"""meh4443_text_length_checks

Revision ID: 87f92b7a76b5
Revises: c3d8f1a6b2e7
Create Date: 2026-12-21 14:30:00.000000+00:00

MEH-4443, text limits part (c) (Sapir 21/12/2026, «מאשרת»): the database
itself refuses an over-long text in the columns where a customer or an owner
writes free text and every writer already caps it in its Pydantic schema.
Until now only the API held the limit; a new writer that skipped the schema
(a script, an import, a future route) could store any length.

Each limit is the LARGEST the API accepts for that column, so nothing the
site accepts today is refused:

  producer_reviews.body        500   ReviewCreateNested (schemas/reviews.py)
  producer_reviews.reply      1000   ReviewReplyUpdate
  rescue_reviews.comment       500   RescueReviewCreate
  product_orders.note          500   OrderCreateIn / CustomRequestIn
  product_orders.proposal_note 500   ProposeChangeIn
  product_order_events.note    500   NoteIn / ProposeChangeIn; system notes are short
  reports.reason               500   ReportCreate
  contact_messages.message    5100   ContactIn 5000 + the stored «נושא: …» prefix

Columns with a writer that has no cap (opening hours, admin notes, static
pages) or whose stored value is built from several fields (a delivery
address) are left out on purpose.

Expand-only (ADR-007). Each CHECK is added NOT VALID, so rows already stored
are not read while the lock is held; new and updated rows are checked at
once. Then each is validated only if no stored row is over its limit, so an
old over-long row can never fail the deploy: that one CHECK stays NOT VALID
and the log says so.

Locks (docs/MIGRATIONS.md «נעילות», the 5c1e9a7d3b20 recipe): the upgrade
runs in an autocommit block, one ALTER per table. Its ACCESS EXCLUSIVE lock
lasts for that one statement, never while another table waits, and
lock_timeout 5 s makes a busy table fail fast. VALIDATE takes SHARE UPDATE
EXCLUSIVE, which blocks no reads or writes. A run cut short can run again: a
CHECK that already exists is not added twice.

char_length counts characters, the same unit Pydantic's max_length counts,
so the two limits agree on Hebrew and emoji text.

Downgrade drops the CHECKs.

# DO NOT change a limit here without the CheckConstraint of the same name in
#        app/models — tests/test_meh4443_text_length_checks.py compares the
#        two, and each limit with its API schema.
"""

from typing import Sequence, Union

import logging

import sqlalchemy as sa
from alembic import op

log = logging.getLogger("alembic.runtime.migration")

# revision identifiers, used by Alembic.
revision: str = "87f92b7a76b5"
down_revision: Union[str, None] = "c3d8f1a6b2e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (constraint name, table, column, most characters)
TEXT_LIMITS = (
    ("ck_producer_reviews_body_len", "producer_reviews", "body", 500),
    ("ck_producer_reviews_reply_len", "producer_reviews", "reply", 1000),
    ("ck_rescue_reviews_comment_len", "rescue_reviews", "comment", 500),
    ("ck_product_orders_note_len", "product_orders", "note", 500),
    ("ck_product_orders_proposal_note_len", "product_orders", "proposal_note", 500),
    ("ck_product_order_events_note_len", "product_order_events", "note", 500),
    ("ck_reports_reason_len", "reports", "reason", 500),
    ("ck_contact_messages_message_len", "contact_messages", "message", 5100),
)


def _by_table() -> dict[str, list[tuple[str, str, int]]]:
    tables: dict[str, list[tuple[str, str, int]]] = {}
    for name, table, column, most in TEXT_LIMITS:
        tables.setdefault(table, []).append((name, column, most))
    return tables


def _add(table: str, checks: list[tuple[str, str, int]]) -> str:
    adds = ", ".join(
        f"ADD CONSTRAINT {name} CHECK (char_length({column}) <= {most}) NOT VALID"
        for name, column, most in checks
    )
    return f"ALTER TABLE {table} {adds}"


def _over(bind: sa.engine.Connection, table: str, column: str, most: int) -> int:
    return int(
        bind.execute(
            sa.text(
                f"SELECT count(*) FROM {table} WHERE char_length({column}) > {most}"
            )
        ).scalar_one()
    )


def upgrade() -> None:
    if op.get_context().as_sql:
        # Offline `--sql` (the squawk lint renders it): no rows to count, so
        # the SQL shows the ADD and the VALIDATE. Never run by hand.
        for table, checks in _by_table().items():
            op.execute(_add(table, checks))
            for name, _column, _most in checks:
                op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {name}")
        return
    # REUSES: 5c1e9a7d3b20 (one short transaction per table).
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = '5s'")
        bind = op.get_bind()
        have = {
            str(n)
            for (n,) in bind.execute(
                sa.text(
                    "SELECT conname FROM pg_constraint WHERE conname LIKE 'ck_%_len'"
                )
            )
        }
        for table, checks in _by_table().items():
            missing = [c for c in checks if c[0] not in have]
            if missing:
                op.execute(_add(table, missing))
            for name, column, most in checks:
                over = _over(bind, table, column, most)
                if over:
                    log.warning(
                        "MEH-4443: %s left NOT VALID, %s stored row(s) over %s",
                        name,
                        over,
                        most,
                    )
                    continue
                # SHARE UPDATE EXCLUSIVE: reads and writes go on during the scan.
                op.execute(f"ALTER TABLE {table} VALIDATE CONSTRAINT {name}")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for name, table, _column, _most in reversed(TEXT_LIMITS):
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {name}")
