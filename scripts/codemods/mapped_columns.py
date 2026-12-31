"""
Module:   mapped_columns
Purpose:  Give every ORM column a typed `Mapped[...]` annotation, so mypy sees
          `producer.name` as `str | None` instead of `Column[str]` (the cause of
          most `# type: ignore[assignment]` / `[arg-type]` in backend/app).
          `x = Column(T, ...)` in a mapped class becomes
          `x: Mapped[P] = mapped_column(T, ...)` with the same arguments.
Touches:  backend/app/models/*.py (or the files named on the command line).
Does NOT: change a column's type, nullability, default or name. The Python type
          P is read from the live metadata (column.type.python_type), and
          `| None` is added exactly when column.nullable is True, so the
          annotation never decides nullability (mapped_column takes it from the
          annotation only when `nullable=` is absent, and then they agree).
          It leaves alone: Core `Table(...)` columns, `deferred(...)`, columns
          a helper function returns, columns in unmapped mixins, and any
          assignment already annotated. Each is printed as LEFT.
Why mapped_column and not an annotation on Column: mypy rejects
          `x: Mapped[int] = Column(Integer)` ("Column[int]" is not
          "Mapped[int]"); SQLAlchemy 2.0's typed form is mapped_column.
JSON / JSONB columns get `Any`: python_type says dict, but rows also hold lists.
Safe to run twice: an annotated assignment is skipped.
Related:  the schema proof for this change compares the PostgreSQL DDL of every
          table and index before and after (PR body of the Mapped branch).
History:  MEH-4467 (creation, 31/12/2026).

USAGE (from backend/)
  uv run --frozen python ../scripts/codemods/mapped_columns.py [--dry] [FILE...]
"""
from __future__ import annotations

import ast
import datetime
import decimal
import importlib
import os
import sys
import uuid
from pathlib import Path
from typing import Any

sys.path.insert(0, ".")
os.environ.setdefault("DATABASE_URL", "postgresql://x:y@localhost/z")

from sqlalchemy import ARRAY, JSON, Enum  # noqa: E402
from sqlalchemy.types import TypeDecorator  # noqa: E402
from sqlalchemy.dialects.postgresql import JSONB  # noqa: E402
from sqlalchemy.orm import ColumnProperty, configure_mappers  # noqa: E402

# python type -> (annotation text, the import that makes the name exist)
_SIMPLE: dict[type, tuple[str, str | None]] = {
    str: ("str", None),
    int: ("int", None),
    float: ("float", None),
    bool: ("bool", None),
    bytes: ("bytes", None),
    datetime.datetime: ("datetime", "from datetime import datetime"),
    datetime.date: ("date", "from datetime import date"),
    datetime.time: ("time", "from datetime import time"),
    datetime.timedelta: ("timedelta", "from datetime import timedelta"),
    decimal.Decimal: ("Decimal", "from decimal import Decimal"),
    uuid.UUID: ("uuid.UUID", "import uuid"),
}


def _py(sqltype: Any, needs: set[str], mod: Any) -> str:
    if isinstance(sqltype, (JSON, JSONB)):
        needs.add("from typing import Any")
        return "Any"
    if isinstance(sqltype, ARRAY):
        return f"list[{_py(sqltype.item_type, needs, mod)}]"
    if isinstance(sqltype, Enum) and sqltype.enum_class is not None:
        name = sqltype.enum_class.__name__
        if getattr(mod, name, None) is sqltype.enum_class:
            return name
        return "str"
    if isinstance(sqltype, TypeDecorator):
        # UtcDateTime and friends: the Python value is the wrapped type's
        return _py(sqltype.impl_instance, needs, mod)
    try:
        p = sqltype.python_type
    except NotImplementedError:
        needs.add("from typing import Any")
        return "Any"
    text, imp = _SIMPLE.get(p, (None, None))
    if text is None:
        needs.add("from typing import Any")
        return "Any"
    if imp:
        needs.add(imp)
    return text


def _is_column_call(node: ast.AST) -> ast.expr | None:
    if not isinstance(node, ast.Call):
        return None
    f = node.func
    if isinstance(f, ast.Name) and f.id == "Column":
        return f
    if isinstance(f, ast.Attribute) and f.attr == "Column":
        return f
    return None


def _users_of(cls: Any) -> list[Any]:
    from app.database import Base

    if cls is None:
        return []
    return [m for m in Base.registry.mappers if cls in m.class_.__mro__[1:]]


def _shape(prop: Any) -> tuple[str, bool] | None:
    if not isinstance(prop, ColumnProperty):
        return None
    col = prop.columns[0]
    return (repr(col.type), bool(col.nullable))


def _bound_elsewhere(mod: Any, name: str, want: Any) -> bool:
    """True when `name` exists in the module as something other than `want`."""
    have = getattr(mod, name, want)
    return have is not want


def convert(path: Path, dry: bool) -> tuple[int, list[str]]:
    modname = "app.models." + path.stem
    mod = importlib.import_module(modname)
    src = path.read_text()
    lines = src.splitlines(keepends=True)
    tree = ast.parse(src)
    edits: list[tuple[int, int, int, str]] = []  # (line, col_start, col_end, text)
    needs: set[str] = set()
    left: list[str] = []
    done = 0
    for cdef in [n for n in tree.body if isinstance(n, ast.ClassDef)]:
        cls = getattr(mod, cdef.name, None)
        mapper = cls.__dict__.get("__mapper__") if cls is not None else None
        attr_names = {
            s.targets[0].id
            for s in cdef.body
            if isinstance(s, ast.Assign) and isinstance(s.targets[0], ast.Name)
        }
        for st in cdef.body:
            if not (isinstance(st, ast.Assign) and len(st.targets) == 1 and isinstance(st.targets[0], ast.Name)):
                continue
            key = st.targets[0].id
            func = _is_column_call(st.value)
            if func is None:
                if isinstance(st.value, ast.Call) and "Column" in ast.unparse(st.value)[:200]:
                    left.append(f"{path.name}:{st.lineno} {cdef.name}.{key}: not a direct Column(...)")
                continue
            # a mixin's column is read from the mapped classes that use it; all
            # of them must agree, or the column is left as it is.
            mappers = [mapper] if mapper is not None else _users_of(cls)
            props = [m.attrs.get(key) for m in mappers]
            if not props or len({_shape(p) for p in props}) != 1:
                left.append(f"{path.name}:{st.lineno} {cdef.name}.{key}: no single mapped column")
                continue
            prop = props[0]
            if not isinstance(prop, ColumnProperty):
                left.append(f"{path.name}:{st.lineno} {cdef.name}.{key}: no column property")
                continue
            col = prop.columns[0]
            t = _py(col.type, needs, mod)
            # a field named like its own type (`date: Mapped[date]`) would make
            # SQLAlchemy read the field: qualify through the datetime module.
            base = t.split("[")[-1].rstrip("]")
            if base in attr_names or (base in {"date", "time", "datetime", "timedelta"} and _bound_elsewhere(mod, base, getattr(datetime, base))):
                needs.add("import datetime as dt")
                t = t.replace(base, "dt." + base)
            ann = f"Mapped[{t} | None]" if col.nullable else f"Mapped[{t}]"
            tgt = st.targets[0]
            edits.append((tgt.lineno, tgt.end_col_offset, tgt.end_col_offset, f": {ann}"))
            fs, fe = func.col_offset, func.end_col_offset
            edits.append((func.lineno, fs, fe, "mapped_column"))
            done += 1
    if not edits:
        return 0, left
    needs.add("from sqlalchemy.orm import Mapped, mapped_column")
    for ln, cs, ce, text in sorted(edits, key=lambda e: (e[0], e[1]), reverse=True):
        s = lines[ln - 1]
        lines[ln - 1] = s[:cs] + text + s[ce:]
    out = "".join(lines)
    missing = [imp for imp in sorted(needs) if not _has_import(out, imp)]
    if missing:
        out = _add_imports(out, missing)
    if not dry:
        path.write_text(out)
    return done, left


def _has_import(src: str, imp: str) -> bool:
    if imp.startswith("from "):
        mod, names = imp[5:].split(" import ")
        tree = ast.parse(src)
        have = {
            a.asname or a.name
            for n in ast.walk(tree)
            if isinstance(n, ast.ImportFrom) and n.module == mod
            for a in n.names
        }
        return all(x.strip() in have for x in names.split(","))
    return any(line.strip() == imp for line in src.splitlines())


def _add_imports(src: str, imps: list[str]) -> str:
    tree = ast.parse(src)
    last = 0
    for n in tree.body:
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            last = n.end_lineno or n.lineno
        elif last:
            break
    lines = src.splitlines(keepends=True)
    lines[last:last] = [i + "\n" for i in imps]
    return "".join(lines)


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--dry"]
    dry = "--dry" in sys.argv
    import app.models  # noqa: F401

    configure_mappers()
    files = [Path(a) for a in args] or sorted(Path("app/models").glob("*.py"))
    total = 0
    for f in files:
        if f.name == "__init__.py":
            continue
        n, left = convert(f, dry)
        total += n
        if n:
            print(f"{f}: {n} columns")
        for line in left:
            print("LEFT", line)
    print(f"converted {total} columns{' (dry run)' if dry else ''}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
