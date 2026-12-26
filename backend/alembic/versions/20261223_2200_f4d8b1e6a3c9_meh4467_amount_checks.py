"""meh4467_amount_checks

Revision ID: f4d8b1e6a3c9
Revises: d4a7e1c9b6f3
Create Date: 2026-12-23 22:00:00.000000+00:00

MEH-4467: the database itself refuses a negative price, a negative amount, a
quantity below one and a star rating outside 1 to 5. Until now only the API
schemas held these limits, so a writer that skips the schema (a script, an
import, a future route) could store them, and one field of the API could too:
an event's max_participants took -5.

One CHECK per table, ck_<table>_amounts. A CHECK passes on NULL, so a column
that is empty stays allowed. 0 stays allowed for every price and limit: it
means «free», or a full event, and rows with it may exist. Quantity in a group
buy is at least 1, as its schemas demand.

Expand-only (ADR-007). REUSES: 87f92b7a76b5, the text-length CHECKs: each is
added NOT VALID, so stored rows are not read while the lock is held and new or
updated rows are checked at once; then it is validated only if no stored row
breaks it. An old bad row can never fail the deploy: that one CHECK stays NOT
VALID and the log says so (docs/MIGRATIONS.md says what to do then).

Locks: an autocommit block, one ALTER per table, lock_timeout 5 s. VALIDATE
takes SHARE UPDATE EXCLUSIVE, which blocks no reads or writes. A run cut short
can run again: a CHECK that already exists is not added twice.

Downgrade drops the CHECKs.

# DO NOT change a rule here without the CheckConstraint of the same name in
#        app/models: tests/test_meh4467_amount_checks.py compares the two.
"""

# squawk-ok: online-branch — online each CHECK is added NOT VALID and validated only when no stored row breaks it; no row is changed or deleted

from typing import Sequence, Union

import logging

import sqlalchemy as sa
from alembic import op

log = logging.getLogger("alembic.runtime.migration")

# revision identifiers, used by Alembic.
revision: str = "f4d8b1e6a3c9"
down_revision: Union[str, None] = "d4a7e1c9b6f3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# table -> the rule every row keeps. The constraint is ck_<table>_amounts.
AMOUNT_RULES = {
    "products": "price_min >= 0 AND price_max >= 0",
    "delivery_areas": (
        "min_order >= 0 AND delivery_fee >= 0 AND free_delivery_above >= 0 "
        "AND delivery_days_min >= 0 AND delivery_days_max >= 0"
    ),
    "producers": (
        "delivery_min_order >= 0 AND delivery_fee >= 0 AND "
        "free_delivery_above >= 0 AND delivery_days_min >= 0 AND "
        "delivery_days_max >= 0"
    ),
    "home_products": "price >= 0",
    "home_product_ratings": "stars BETWEEN 1 AND 5",
    "producer_reviews": "stars BETWEEN 1 AND 5",
    "events": "price >= 0 AND max_participants >= 0",
    "experiences": (
        "price_per_person >= 0 AND duration_minutes >= 0 AND "
        "min_participants >= 0 AND max_participants >= 0 AND "
        "participants_count >= 0"
    ),
    "group_buys": (
        "price_per_unit_regular >= 0 AND price_per_unit_group >= 0 AND "
        "min_participants >= 0 AND max_participants >= 0 AND max_units >= 0"
    ),
    "group_buy_commits": "quantity >= 1",
    "group_buy_waitlist": "quantity >= 1",
    "rescue_offers": "value_min_agorot >= 0 AND value_max_agorot >= 0",
    "product_orders": "proposed_total_agorot >= 0",
}


def _name(table: str) -> str:
    return f"ck_{table}_amounts"


def _add(table: str, rule: str) -> str:
    return f"ALTER TABLE {table} ADD CONSTRAINT {_name(table)} CHECK ({rule}) NOT VALID"


def _validate(table: str) -> str:
    return f"ALTER TABLE {table} VALIDATE CONSTRAINT {_name(table)}"


def _breaking(bind: sa.engine.Connection, table: str, rule: str) -> int:
    # NOT (rule) is NULL, so not counted, where the CHECK would pass on NULL.
    return int(
        bind.execute(
            sa.text(f"SELECT count(*) FROM {table} WHERE NOT ({rule})")
        ).scalar_one()
    )


def upgrade() -> None:
    if op.get_context().as_sql:
        # Offline `--sql` (the squawk lint renders it): no rows to count, so
        # the SQL shows the ADD and the VALIDATE. Never run by hand.
        for table, rule in AMOUNT_RULES.items():
            op.execute(_add(table, rule))
            op.execute(_validate(table))
        return
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = '5s'")
        bind = op.get_bind()
        have = {
            str(n)
            for (n,) in bind.execute(
                sa.text(
                    "SELECT conname FROM pg_constraint "
                    "WHERE conname LIKE 'ck_%_amounts'"
                )
            )
        }
        for table, rule in AMOUNT_RULES.items():
            if _name(table) not in have:
                op.execute(_add(table, rule))
            bad = _breaking(bind, table, rule)
            if bad:
                log.warning(
                    "MEH-4467: %s left NOT VALID, %s stored row(s) break it",
                    _name(table),
                    bad,
                )
                continue
            # SHARE UPDATE EXCLUSIVE: reads and writes go on during the scan.
            op.execute(_validate(table))


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    for table in reversed(AMOUNT_RULES):
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {_name(table)}")
