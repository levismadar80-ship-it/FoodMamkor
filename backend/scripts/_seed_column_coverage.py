"""
Module:   _seed_column_coverage
Purpose:  The column half of the seed coverage contract (MEH-4877). The table
          half (check_seed_coverage.py) fails a NEW TABLE nobody classified,
          but a new COLUMN on a seeded table passed with no demo row using it,
          so a feature reached staging with nothing to show it (a new delivery
          mode, a new badge flag). This lists every column of a seeded table
          that no seeded row fills, and compares it with a baseline that may
          only shrink.
Touches:  Reads the DB named by DATABASE_URL: one SELECT EXISTS per column.
          Reads SEED_COLUMN_BASELINE. NO WRITES.
Does NOT: run against staging or production (same scope limit as
          check_seed_coverage.py, its only caller). Does NOT judge whether a
          value is realistic, only that some demo row has one.
Related:  backend/scripts/check_seed_coverage.py `main` ·
          backend/scripts/seed_column_baseline.txt · docs/SEED_COVERAGE.md
          «Columns».
History:  MEH-4877 (creation).
"""

from __future__ import annotations

from pathlib import Path

from sqlalchemy import ARRAY, JSON, Boolean, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB

SEED_COLUMN_BASELINE = Path(__file__).with_name("seed_column_baseline.txt")


def _filled_condition(col) -> str:  # noqa: ANN001
    """SQL that is true for a row whose value shows something on a screen."""
    name = f'"{col.name}"'
    kind = col.type
    if isinstance(kind, Boolean):
        # A flag shows its screen only when true; false is the default.
        return f"{name} IS TRUE"
    if isinstance(kind, (JSON, JSONB)):
        return f"{name} IS NOT NULL AND {name}::text NOT IN ('null', '{{}}', '[]')"
    if isinstance(kind, ARRAY):
        return f"{name} IS NOT NULL AND cardinality({name}) > 0"
    if isinstance(kind, (String, Text)):
        return f"{name} IS NOT NULL AND {name} <> ''"
    return f"{name} IS NOT NULL"


def unfilled_columns(db, metadata, tables: set[str]) -> set[str]:  # noqa: ANN001
    """`table.column` for every column of `tables` that no row fills."""
    out = set()
    for table_name in sorted(tables):
        table = metadata.tables[table_name]
        for col in table.columns:
            if col.primary_key:
                continue
            sql = f'SELECT EXISTS (SELECT 1 FROM "{table_name}" WHERE {_filled_condition(col)})'
            if not db.execute(text(sql)).scalar():
                out.add(f"{table_name}.{col.name}")
    return out


def read_baseline(path: Path = SEED_COLUMN_BASELINE) -> set[str]:
    """Baseline entries; `#` starts a comment, so a line may say why."""
    entries = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        entry = line.split("#", 1)[0].strip()
        if entry:
            entries.add(entry)
    return entries


def compare(unfilled: set[str], baseline: set[str]) -> tuple[list[str], list[str]]:
    """(new: unfilled and not in the baseline, stale: in the baseline but filled or gone)."""
    return sorted(unfilled - baseline), sorted(baseline - unfilled)


def print_columns(new: list[str], stale: list[str]) -> None:
    """The human report of `compare`'s two lists."""
    if new:
        print("\n### UNFILLED COLUMN — no demo row has a value (MEH-4877)\n")
        for c in new:
            print(f"  - {c}")
        print(
            "\nSeed a demo value for each (seed_demo_business.py or "
            "_seed_every_state.py), or add it to seed_column_baseline.txt "
            "with `# <why a demo row must not have it>`."
        )
    if stale:
        print("\n### STALE BASELINE — column now filled or gone (MEH-4877)\n")
        for c in stale:
            print(f"  - {c}")
        print("\nDelete these lines from scripts/seed_column_baseline.txt.")
