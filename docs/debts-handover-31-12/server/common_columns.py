"""
Module:   common_columns (codemod)
Purpose:  The same column written out in dozens of models gets one name, in SQLAlchemy 2.0's
          own way: Annotated[type, mapped_column(...)]. Only statements that mean exactly the
          same are replaced; `text("now()")` and `func.now()` are the same DEFAULT now().
Touches:  backend/app/models/*.py, and writes backend/app/models/common_columns.py.
Run:      from backend/, after move_classes.py; then ruff F401 + format, then schema_dump.py.
"""
import ast
import collections
import pathlib
import re
import sys

HOME = pathlib.Path("app/models/common_columns.py")
HOME.write_text('''# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   common_columns
Purpose:  The columns that many tables spell the same way, by one name each
          (SQLAlchemy 2.0 «Mapping whole column declarations to Python types»).
Touches:  nothing.
Does NOT: fit a column that differs in any argument: that one is written out.
Related:  app/models/utc_datetime.py (the type, false_flag, CreatedAt).
History:  MEH-4467 (creation, from identical lines in the model files).
"""

import uuid
from datetime import datetime
from typing import Annotated

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import mapped_column

from app.models.utc_datetime import UtcDateTime
from app.utils.clock import utc_now

UuidPk = Annotated[
    uuid.UUID, mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
]
CreatedNow = Annotated[
    datetime,
    mapped_column(
        UtcDateTime, nullable=False, default=utc_now, server_default=func.now()
    ),
]
UpdatedNow = Annotated[
    datetime,
    mapped_column(
        UtcDateTime,
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
    ),
]
''', "utf-8")


def key(value):
    c = ast.parse(re.sub(r"text\([\"']now\(\)[\"']\)", "func.now()", ast.unparse(value)), mode="eval").body
    if not (isinstance(c, ast.Call) and ast.unparse(c.func) == "mapped_column"):
        return None
    return tuple(map(ast.unparse, c.args)), frozenset((k.arg, ast.unparse(k.value)) for k in c.keywords)


KNOWN = {}
for n in ast.parse(HOME.read_text("utf-8")).body:
    if isinstance(n, ast.Assign) and isinstance(n.value, ast.Subscript):
        kind, col = n.value.slice.elts
        KNOWN[(f"Mapped[{ast.unparse(kind)}]", key(col))] = n.targets[0].id
count = collections.Counter()


def keeps_order(cls):
    """SQLAlchemy places an attribute that is only an annotation after the columns a helper
    call makes (`producer_id = _producer_id()`): such a class writes «= mapped_column()»."""
    return any(
        isinstance(n, ast.Assign) and isinstance(n.value, ast.Call) and ast.unparse(n.value.func).startswith("_")
        for n in cls.body
    )


for p in sorted(pathlib.Path("app/models").glob("*.py")):
    if p == HOME:
        continue
    s = p.read_text("utf-8")
    lines, used = s.splitlines(keepends=True), set()
    tree = ast.parse(s)
    found = [n for n in ast.walk(tree) if isinstance(n, ast.AnnAssign) and n.value]
    explicit = {id(n) for c in ast.walk(tree) if isinstance(c, ast.ClassDef) and keeps_order(c) for n in c.body}
    for n in sorted(found, key=lambda n: -n.lineno):
        name = KNOWN.get((ast.unparse(n.annotation), key(n.value)))
        block = "".join(lines[n.lineno - 1 : n.end_lineno])
        if not name:
            continue
        note = re.findall(r"#.*", block)
        pad = " " * n.col_offset
        lines[n.lineno - 1 : n.end_lineno] = [*(f"{pad}{c}\n" for c in note), f"{pad}{n.target.id}: Mapped[{name}]{' = mapped_column()' if id(n) in explicit else ''}\n"]
        used.add(name)
        count[name] += 1
    if used:
        body = ast.parse("".join(lines)).body
        stop = min(n.lineno for n in body if isinstance(n, (ast.ClassDef, ast.FunctionDef)))
        last = max(n.end_lineno for n in body if isinstance(n, (ast.Import, ast.ImportFrom)) and n.lineno < stop)
        lines.insert(last, f"from app.models.common_columns import {', '.join(sorted(used))}\n")
        p.write_text("".join(lines), "utf-8")
print(dict(count), file=sys.stderr)
