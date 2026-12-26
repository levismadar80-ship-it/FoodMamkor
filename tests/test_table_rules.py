"""MEH-4460: every NEW table meets five base rules; existing gaps only shrink.

Rules, checked over `Base.metadata` with every model module imported:
  timestamps  created_at and updated_at columns
  fk_index    each foreign key's first column leads an index, the PK or a
              unique constraint (Postgres does not index FKs by itself)
  bool_null   no nullable Boolean (three states where two were meant)
  fk_ondelete each foreign key says what a delete of its parent does
              (CASCADE / SET NULL / RESTRICT), as GitLab's migration guide
              requires; Postgres' silent default is NO ACTION (MEH-4443)
  retention   a row in docs/data/retention.tsv saying how long rows are kept

Tables that broke a rule before this test are listed in
tests/table_rules_exempt.txt, one `rule<TAB>subject` per line. A line whose gap
is fixed fails too, so the list only shrinks (step C of MEH-4443 fixes them).
"""

from __future__ import annotations

import importlib
import re
import pkgutil
from pathlib import Path

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    PrimaryKeyConstraint,
    Table,
    UniqueConstraint,
    func,
    text,
)

import app.models as models_pkg
from app.database import Base

ROOT = Path(__file__).resolve().parent.parent
EXEMPT_FILE = ROOT / "tests" / "table_rules_exempt.txt"
RETENTION_FILE = ROOT / "docs" / "data" / "retention.tsv"

FIX = {
    "timestamps": "add created_at and updated_at (server_default now(); updated_at onupdate)",
    "fk_index": "add index=True on the FK column, or an Index that starts with it",
    "bool_null": "make it nullable=False with a server_default",
    "fk_ondelete": "pass ondelete= to ForeignKey: CASCADE (the row is the parent's), SET NULL (keep it), or RESTRICT",
    "retention": "add a row to docs/data/retention.tsv (table, policy, where)",
}


def _load_models() -> None:
    for mod in pkgutil.iter_modules(models_pkg.__path__):
        importlib.import_module(f"{models_pkg.__name__}.{mod.name}")


def _retention_tables() -> set[str]:
    rows = [
        line.split("\t")
        for line in RETENTION_FILE.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    ]
    assert rows[0] == ["table", "policy", "where"], "retention.tsv header changed"
    for row in rows[1:]:
        assert len(row) == 3 and all(cell.strip() for cell in row), (
            f"bad retention row: {row}"
        )
    return {row[0] for row in rows[1:]}


def _leading_columns(table: Table) -> set[str]:
    """Columns that lead something Postgres can search an FK by: a full index
    whose first element is a plain column, the PK, or a unique constraint.
    A partial index misses the rows outside it (unless its only condition is
    that the FK IS NOT NULL), an expression index
    starts with the expression, and a CHECK is no index at all."""
    leads: set[str] = set()
    for ix in table.indexes:
        first = ix.expressions[0] if ix.expressions else None
        if not isinstance(first, Column):
            continue
        where = ix.dialect_options["postgresql"].get("where")
        # `WHERE fk IS NOT NULL` still covers every row an FK lookup can match.
        if where is not None and not re.fullmatch(
            rf"\(?{first.name} IS NOT NULL\)?", str(where).strip(), re.IGNORECASE
        ):
            continue
        leads.add(first.name)
    for con in table.constraints:
        if isinstance(con, (PrimaryKeyConstraint, UniqueConstraint)) and len(
            con.columns
        ):
            leads.add(con.columns.values()[0].name)
    return leads


def gaps(metadata: MetaData, retention: set[str]) -> set[tuple[str, str]]:
    """Every (rule, subject) the metadata breaks. subject = table or table.column."""
    found: set[tuple[str, str]] = set()
    for name, table in metadata.tables.items():
        cols = table.c
        if "created_at" not in cols or "updated_at" not in cols:
            found.add(("timestamps", name))
        leads = _leading_columns(table)
        for fk in table.foreign_key_constraints:
            first = fk.elements[0].parent.name
            if first not in leads:
                found.add(("fk_index", f"{name}.{first}"))
            if not fk.ondelete:
                found.add(("fk_ondelete", f"{name}.{first}"))
        for col in cols:
            if isinstance(col.type, Boolean) and col.nullable:
                found.add(("bool_null", f"{name}.{col.name}"))
        if name not in retention:
            found.add(("retention", name))
    return found


def _exempt() -> set[tuple[str, str]]:
    out: set[tuple[str, str]] = set()
    for line in EXEMPT_FILE.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        parts = line.split("\t")
        assert len(parts) == 2, (
            f"{EXEMPT_FILE.name}: expected rule<TAB>subject, got {line!r}"
        )
        rule, subject = parts
        assert rule in FIX, f"unknown rule {rule!r} in {EXEMPT_FILE.name}"
        assert (rule, subject) not in out, (
            f"{EXEMPT_FILE.name}: duplicate line {line!r}"
        )
        out.add((rule, subject))
    return out


def test_new_tables_meet_the_base_rules() -> None:
    _load_models()
    new = gaps(Base.metadata, _retention_tables()) - _exempt()
    assert not new, "A table breaks a base rule (MEH-4460):\n" + "\n".join(
        f"  {subject}: {rule} → {FIX[rule]}" for rule, subject in sorted(new)
    )


def test_exempt_list_only_shrinks() -> None:
    _load_models()
    stale = _exempt() - gaps(Base.metadata, _retention_tables())
    assert not stale, (
        "Fixed (or gone) but still exempt; delete these lines from "
        f"{EXEMPT_FILE.name}:\n" + "\n".join(f"  {r}\t{s}" for r, s in sorted(stale))
    )


def test_retention_rows_name_real_tables() -> None:
    _load_models()
    ghosts = _retention_tables() - set(Base.metadata.tables)
    assert not ghosts, f"retention.tsv names tables that do not exist: {sorted(ghosts)}"


def test_each_rule_catches_its_own_gap() -> None:
    """Control: a good table passes; each broken copy fails exactly its rule."""

    def build(**broken: bool) -> MetaData:
        md = MetaData()
        Table(
            "parent",
            md,
            Column("id", Integer, primary_key=True),
            Column("created_at", Integer),
            Column("updated_at", Integer),
        )
        cols = [
            Column("id", Integer, primary_key=True),
            Column(
                "parent_id",
                Integer,
                ForeignKey(
                    "parent.id",
                    ondelete=None if broken.get("fk_ondelete") else "CASCADE",
                ),
                index=not broken.get("fk_index"),
            ),
            Column("flag", Boolean, nullable=bool(broken.get("bool_null"))),
        ]
        if not broken.get("timestamps"):
            cols += [Column("created_at", Integer), Column("updated_at", Integer)]
        Table("child", md, *cols)
        return md

    full = {"parent", "child"}
    assert gaps(build(), full) == set()
    assert gaps(build(timestamps=True), full) == {("timestamps", "child")}
    assert gaps(build(fk_index=True), full) == {("fk_index", "child.parent_id")}
    assert gaps(build(bool_null=True), full) == {("bool_null", "child.flag")}
    assert gaps(build(fk_ondelete=True), full) == {("fk_ondelete", "child.parent_id")}
    assert gaps(build(), {"parent"}) == {("retention", "child")}


def _fk_gap(*extra: object, pk_first: bool = False) -> set[tuple[str, str]]:
    """fk_index gaps of a child table whose only extra structure is `extra`."""
    md = MetaData()
    Table("parent", md, Column("id", Integer, primary_key=True))
    Table(
        "child",
        md,
        Column("parent_id", Integer, ForeignKey("parent.id"), primary_key=pk_first),
        Column("other", Integer, primary_key=not pk_first),
        *extra,
    )
    return {g for g in gaps(md, {"parent", "child"}) if g[0] == "fk_index"}


def test_fk_index_shapes() -> None:
    """Control: which structures count as indexing the FK, and which do not."""
    missing = {("fk_index", "child.parent_id")}
    assert _fk_gap() == missing
    assert _fk_gap(pk_first=True) == set()
    assert _fk_gap(Index("ix_c", "parent_id", "other")) == set()
    assert _fk_gap(UniqueConstraint("parent_id", "other")) == set()
    assert _fk_gap(Index("ix_c", "other", "parent_id")) == missing
    assert _fk_gap(UniqueConstraint("other", "parent_id")) == missing
    assert (
        _fk_gap(Index("ix_c", "parent_id", postgresql_where=text("other > 0")))
        == missing
    )
    not_null = text("parent_id IS NOT NULL")
    assert (
        _fk_gap(Index("ix_c", "parent_id", "other", postgresql_where=not_null)) == set()
    )
    assert _fk_gap(CheckConstraint("parent_id > 0")) == missing
    assert _fk_gap(Index("ix_c", func.abs(text("other")), "parent_id")) == missing
