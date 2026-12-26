"""Every status value a screen can show has a row in docs/checks/rows/.

Sapir 24/12/2026: a page looks fine in one state and broken in another nobody
opened. A new value in a CHECK constraint is a new state of some screen, so it
needs a row («not checked yet» is a valid one). Reads the models, not a list.

Does NOT see: columns whose values live only in Python (UNREADABLE below), or
states that are not a column («event passed», «cart is empty»). Those rows are
kept by hand and by the PR reviewer.
"""

from __future__ import annotations

import csv
import re
from pathlib import Path

import app.models  # noqa: F401 — registers every table on Base.metadata
from app.database import Base
from sqlalchemy import CheckConstraint

ROWS = Path(__file__).resolve().parent.parent / "docs" / "checks" / "rows"

# No screen of its own: the reason, so the list cannot grow in silence.
NO_SCREEN = {
    "billable_events.status": "a ledger line, summed on the statement",
    "billing_statements.status": "nothing writes it yet (STATE_MACHINES.md)",
    "billing_state_changes.from_state": "a log of business_billing.state",
    "billing_state_changes.to_state": "a log of business_billing.state",
    "billing_adjustments.status": "nothing writes it yet (STATE_MACHINES.md)",
    "producer_reviews.ai_moderation_status": "the model's verdict, never shown as a state",
    "producer_reviews.reply_ai_moderation_status": "the model's verdict, never shown as a state",
    "product_orders.payment_status": "one value only",
    "product_order_events.to_status": "a log of product_orders.status",
}

# The allowed values are not in the database schema, so a new one is not seen.
UNREADABLE = {
    "admin_passkeys.backup_state",
    "ai_visibility_runs.status",
    "category_requests.status",
    "experiences.moderation_status",
    "experiences.status",
    "group_buys.status",
    "home_products.moderation_status",
    "kashrut_badge_requests.status",
    "outbound_messages.status",
    "outreach_leads.status",
    "producer_name_change_requests.status",
    "producers.availability_status",
    "producers.availability_state",
    "producers.status",
    "producers.video_status",
    "product_order_events.from_status",
    "reports.status",
}


def status_values(metadata) -> dict[str, list[str]]:
    """«table.column» → its values from the CHECK constraint, [] when there is none."""
    out = {}
    for table in metadata.tables.values():
        for column in table.columns:
            if not re.fullmatch(r"(.*_)?(status|state)", column.name):
                continue
            values: list[str] = []
            for rule in table.constraints:
                text = str(rule.sqltext) if isinstance(rule, CheckConstraint) else ""
                listed = re.search(rf"\b{column.name}\s+IN\s*\(([^)]*)\)", text, re.I)
                if listed:
                    values = re.findall(r"'([^']*)'", listed[1])
            out[f"{table.name}.{column.name}"] = values
    return out


def values_in_rows() -> set[str]:
    found = set()
    for path in ROWS.glob("*.tsv"):
        with path.open(encoding="utf-8", newline="") as fh:
            for row in csv.DictReader(fh, delimiter="\t", quoting=csv.QUOTE_NONE):
                found.update(v.strip() for v in row["value"].split(",") if v.strip())
    return found


def needed(values: dict[str, list[str]]) -> set[str]:
    return {
        f"{col}={v}"
        for col, vals in values.items()
        if col not in NO_SCREEN
        for v in vals
    }


def test_control_both_sides_are_read():
    values = status_values(Base.metadata)
    assert "cancelled" in values["product_orders.status"]
    assert "product_orders.status=cancelled" in values_in_rows()
    assert needed({"a.status": ["x", "y"]}) == {"a.status=x", "a.status=y"}


def test_every_status_value_has_a_row():
    missing = sorted(needed(status_values(Base.metadata)) - values_in_rows())
    assert missing == [], (
        "Status values with no row in docs/checks/rows/. For each: python scripts/ops/check_tracker.py "
        f'add <area> state "<what the screen shows>" look --value <value>: {missing}'
    )


def test_no_row_names_a_value_that_is_gone():
    assert sorted(values_in_rows() - needed(status_values(Base.metadata))) == []


def test_columns_without_readable_values_are_named():
    """A column that gains a CHECK leaves the list; a new one without it says so here."""
    blind = {col for col, vals in status_values(Base.metadata).items() if not vals}
    assert blind == UNREADABLE
