"""MEH-4877: the column half of the seed coverage contract. A new column that
no demo row fills, and a baseline line that is no longer true, both fail; a
flag counts only when true, text only when not empty."""

from __future__ import annotations

from pathlib import Path

from sqlalchemy import JSON, Boolean, Column, Integer, String

from scripts._seed_column_coverage import (
    SEED_COLUMN_BASELINE,
    _filled_condition,
    compare,
    read_baseline,
)


def test_a_new_unfilled_column_is_reported() -> None:
    new, stale = compare({"producers.a", "producers.new_flag"}, {"producers.a"})
    assert new == ["producers.new_flag"]
    assert stale == []


def test_a_baseline_line_for_a_filled_or_gone_column_is_stale() -> None:
    new, stale = compare({"producers.a"}, {"producers.a", "producers.now_seeded"})
    assert new == []
    assert stale == ["producers.now_seeded"]


def test_comments_and_blank_lines_are_not_entries(tmp_path: Path) -> None:
    f = tmp_path / "b.txt"
    f.write_text("# header\n\nproducers.a  # why\nproducers.b\n", encoding="utf-8")
    assert read_baseline(f) == {"producers.a", "producers.b"}


def test_what_counts_as_filled() -> None:
    assert _filled_condition(Column("f", Boolean)) == '"f" IS TRUE'
    assert "<> ''" in _filled_condition(Column("t", String))
    assert "'[]'" in _filled_condition(Column("j", JSON))
    assert _filled_condition(Column("n", Integer)) == '"n" IS NOT NULL'


def test_the_real_baseline_reads_and_names_table_dot_column() -> None:
    entries = read_baseline(SEED_COLUMN_BASELINE)
    assert entries
    assert all(e.count(".") == 1 and " " not in e for e in entries)
