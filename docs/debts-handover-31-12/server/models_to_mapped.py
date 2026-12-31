"""
Module:   models_to_mapped
Purpose:  Codemod: `x = Column(T, ...)` in a model class becomes
          `x: Mapped[py] = mapped_column(T, ...)`. Every argument stays as it was;
          the Python type and the `| None` are read from the live table
          (Column.type, Column.nullable), never guessed from the source.
Touches:  rewrites the files given (default: every backend/app/models/*.py).
Does NOT: touch Column() inside Table(...) or __table_args__, relationships
          (unless --relationships), or anything outside the models folder.
          A column named in SKIP stays as it is.
Run:      from backend/:  python <this> [--relationships] [--check] [files...]
          then: ruff check --fix --select I,F401 app/models; ruff format app/models
Related:  schema_dump.py (the before/after proof), strip_unused_ignores.py.
"""

from __future__ import annotations

import importlib
import pkgutil
import sys
import uuid
from decimal import Decimal
from pathlib import Path

import libcst as cst
import libcst.matchers as m
from libcst.codemod import CodemodContext
from libcst.codemod.visitors import AddImportsVisitor, RemoveImportsVisitor

sys.path.insert(0, ".")
import sqlalchemy as sa
from sqlalchemy.orm import configure_mappers

import app.models as pkg

MODULES = [f"app.models.{i.name}" for i in pkgutil.iter_modules(pkg.__path__)]
for name in MODULES:
    importlib.import_module(name)
configure_mappers()
from app.database import Base

# "Class.attr": why it stays a plain Column.
SKIP: dict[str, str] = {}

DT = ("date", "datetime", "time")


def py_type(t: sa.types.TypeEngine) -> str:
    if isinstance(t, sa.types.TypeDecorator):
        t = t.impl_instance if hasattr(t, "impl_instance") else t.impl
    if isinstance(t, sa.ARRAY):
        return f"list[{py_type(t.item_type)}]"
    if isinstance(t, sa.JSON):
        return "Any"
    if isinstance(t, sa.Uuid):
        return "uuid.UUID" if t.as_uuid else "str"
    if isinstance(t, sa.Numeric):  # Float is a Numeric
        return "Decimal" if t.asdecimal else "float"
    p = t.python_type
    if p in (str, int, bool, float, bytes):
        return p.__name__
    if p.__module__ == "datetime" and p.__name__ in DT:
        return p.__name__
    if p is Decimal:
        return "Decimal"
    if p is uuid.UUID:
        return "uuid.UUID"
    raise SystemExit(f"no Python type for {t!r}")


def live(cls_name: str, module: str):
    """The mappers that carry this class's columns: its own, or, for a mixin, its users'."""
    cls = getattr(importlib.import_module(module), cls_name)
    return [mp for mp in Base.registry.mappers if issubclass(mp.class_, cls)]


def column_annotation(cls_name: str, attr: str, module: str) -> str | None:
    found = set()
    for mp in live(cls_name, module):
        prop = mp.attrs.get(attr)
        if prop is None or not hasattr(prop, "columns"):
            continue
        col = mp.local_table.c[prop.columns[0].name]
        found.add(py_type(col.type) + (" | None" if col.nullable else ""))
    if len(found) > 1:
        raise SystemExit(f"{cls_name}.{attr}: {found}")
    return found.pop() if found else None


def relationship_annotation(cls_name: str, attr: str, module: str) -> str | None:
    found = set()
    for mp in live(cls_name, module):
        prop = mp.relationships.get(attr)
        if prop is None:
            continue
        target = prop.mapper.class_.__name__
        if prop.uselist:
            found.add(f'list["{target}"]')
        else:
            required = prop.direction.name == "MANYTOONE" and not any(
                c.nullable for c in prop.local_columns
            )
            found.add(f'"{target}"' if required else f'"{target} | None"')
    if len(found) > 1:
        raise SystemExit(f"{cls_name}.{attr}: {found}")
    return found.pop() if found else None


COLUMN = m.Call(func=m.Name("Column") | m.Attribute(value=m.Name("sa"), attr=m.Name("Column")))
DEFERRED = m.Call(func=m.Name("deferred"), args=[m.Arg(COLUMN)])


class ToMapped(cst.CSTTransformer):
    def __init__(self, ctx: CodemodContext, module: str, tree: cst.Module, rel: bool):
        self.ctx, self.module, self.rel = ctx, module, rel
        self.stack: list[str] = []
        self.done = self.left = 0
        self.targets: set[str] = set()
        # A class attribute called `date` hides the type of that name for the
        # annotations after it, so such a module names its types through `dt`.
        names = {
            n.id if hasattr(n, "id") else n.value
            for c in m.findall(tree, m.ClassDef())
            for s in c.body.body
            for n in [
                getattr(x.target, "target", x.target)
                for x in m.findall(s, m.AssignTarget())
            ]
            if isinstance(n, cst.Name)
        }
        self.dt = "dt." if names & set(DT) else ""
        # Helpers in this module that build a column for several classes.
        self.helpers = {
            f.name.value
            for f in m.findall(tree, m.FunctionDef(returns=m.Annotation()))
            if m.findall(f, m.Return(value=COLUMN))
        } | {"false_flag"}

    # --- helpers -------------------------------------------------------
    def annotation(self, text: str) -> cst.Annotation:
        for t in DT:
            if text.split(" ")[0].removeprefix("list[").rstrip("]") == t:
                text = text.replace(t, self.dt + t, 1)
                if self.dt:
                    AddImportsVisitor.add_needed_import(self.ctx, "datetime", asname="dt")
                else:
                    AddImportsVisitor.add_needed_import(self.ctx, "datetime", t)
        for word, args in {
            "Any": ("typing", "Any"),
            "Decimal": ("decimal", "Decimal"),
            "uuid.UUID": ("uuid", None),
        }.items():
            if word in text:
                AddImportsVisitor.add_needed_import(self.ctx, *args)
        AddImportsVisitor.add_needed_import(self.ctx, "sqlalchemy.orm", "Mapped")
        return cst.Annotation(cst.parse_expression(f"Mapped[{text}]"))

    def mapped(self, call: cst.Call, *extra: cst.Arg) -> cst.Call:
        AddImportsVisitor.add_needed_import(self.ctx, "sqlalchemy.orm", "mapped_column")
        RemoveImportsVisitor.remove_unused_import(self.ctx, "sqlalchemy", "Column")
        return call.with_changes(
            func=cst.Name("mapped_column"), args=[*call.args, *extra]
        )

    # --- classes and helper functions ----------------------------------
    def visit_ClassDef(self, node: cst.ClassDef) -> None:
        self.stack.append(node.name.value)

    def leave_ClassDef(self, old, new):
        self.stack.pop()
        return new

    def visit_FunctionDef(self, node: cst.FunctionDef) -> None:
        self.stack.append(f"def {node.name.value}")

    def leave_FunctionDef(self, old: cst.FunctionDef, new: cst.FunctionDef):
        self.stack.pop()
        name = old.name.value
        declared = m.matches(
            old, m.FunctionDef(decorators=[m.AtLeastN(m.Decorator(m.Name("declared_attr")), n=1)])
        )
        returns_column = bool(m.findall(old, m.Return(value=COLUMN)))
        if not returns_column or not (declared or name in self.helpers):
            return new
        new = new.visit(_ReturnMapped(self))
        if declared:
            cls = self.stack[-1]
            if not (text := column_annotation(cls, name, self.module)):
                raise SystemExit(f"{cls}.{name}: no live column")
            self.done += 1
            return new.with_changes(returns=self.annotation(text))
        AddImportsVisitor.add_needed_import(self.ctx, "sqlalchemy.orm", "MappedColumn")
        sub = cst.ensure_type(new.returns.annotation, cst.Subscript)
        return new.with_changes(
            returns=cst.Annotation(sub.with_changes(value=cst.Name("MappedColumn")))
        )

    # --- the columns ---------------------------------------------------
    def leave_SimpleStatementLine(self, old, new):
        if not self.stack or self.stack[-1].startswith("def ") or len(new.body) != 1:
            return new
        st = new.body[0]
        if isinstance(st, cst.Assign) and len(st.targets) == 1:
            target = st.targets[0].target
        elif isinstance(st, cst.AnnAssign) and st.value is not None:
            if m.matches(st.annotation, m.Annotation(m.Subscript(m.Name("Mapped")))):
                return new
            target = st.target
        else:
            return new
        if not isinstance(target, cst.Name):
            return new
        cls, attr, value = self.stack[-1], target.value, st.value
        if m.matches(value, m.Call(func=m.Name("relationship"))):
            if not self.rel:
                return new
            text = relationship_annotation(cls, attr, self.module)
            if text is None:
                raise SystemExit(f"{cls}.{attr}: no live relationship")
            self.targets.add(text.split('"')[1].split(" ")[0])
        else:
            if m.matches(value, COLUMN):
                value = self.mapped(value)
            elif m.matches(value, DEFERRED):
                value = self.mapped(
                    value.args[0].value,
                    cst.Arg(keyword=cst.Name("deferred"), value=cst.Name("True")),
                )
                RemoveImportsVisitor.remove_unused_import(self.ctx, "sqlalchemy.orm", "deferred")
            elif not (
                m.matches(value, m.Call(func=m.Name("mapped_column")))
                or (isinstance(value, cst.Call) and isinstance(value.func, cst.Name)
                    and value.func.value in self.helpers)
            ):
                return new
            if f"{cls}.{attr}" in SKIP:
                self.left += 1
                return old
            text = column_annotation(cls, attr, self.module)
            if text is None:
                raise SystemExit(f"{cls}.{attr}: no live column")
        self.done += 1
        return new.with_changes(
            body=[cst.AnnAssign(target=target, annotation=self.annotation(text), value=value)]
        )


class _ReturnMapped(cst.CSTTransformer):
    def __init__(self, owner: ToMapped):
        self.owner = owner

    def leave_Return(self, old, new):
        if m.matches(new.value, COLUMN):
            return new.with_changes(value=self.owner.mapped(new.value))
        return new


def add_type_checking(tree: cst.Module, ctx: CodemodContext, targets: set[str], module: str):
    """Names of other modules' models, for the type checker only (they import in circles)."""
    here = {c.name.value for c in m.findall(tree, m.ClassDef())}
    here |= {
        a.evaluated_name
        for i in tree.body if isinstance(i, cst.SimpleStatementLine)
        for f in i.body if isinstance(f, cst.ImportFrom) and not isinstance(f.names, cst.ImportStar)
        for a in f.names
    }
    owners = {mp.class_.__name__: mp.class_.__module__ for mp in Base.registry.mappers}
    need: dict[str, list[str]] = {}
    for t in sorted(targets - here):
        need.setdefault(owners[t], []).append(t)
    if not need:
        return tree
    AddImportsVisitor.add_needed_import(ctx, "typing", "TYPE_CHECKING")
    block = "if TYPE_CHECKING:\n" + "".join(
        f"    from {mod} import {', '.join(names)}\n" for mod, names in sorted(need.items())
    )
    last = max(
        i for i, s in enumerate(tree.body)
        if isinstance(s, cst.SimpleStatementLine)
        and isinstance(s.body[0], (cst.Import, cst.ImportFrom))
        and all(isinstance(x, cst.SimpleStatementLine) for x in tree.body[:i])
    )
    body = list(tree.body)
    body.insert(last + 1, cst.parse_statement(block).with_changes(leading_lines=[cst.EmptyLine(indent=False)]))
    return tree.with_changes(body=body)


def main() -> None:
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    files = [Path(a) for a in sys.argv[1:] if not a.startswith("--")]
    files = files or sorted(Path("app/models").glob("*.py"))
    total = left = 0
    for path in files:
        source = path.read_text("utf-8")
        tree = cst.parse_module(source)
        ctx = CodemodContext()
        module = "app.models." + path.stem
        t = ToMapped(ctx, module, tree, "--relationships" in flags)
        out = tree.visit(t)
        if not t.done:
            left += t.left
            continue
        out = add_type_checking(out, ctx, t.targets, module)
        out = AddImportsVisitor(ctx).transform_module(out)
        out = RemoveImportsVisitor(ctx).transform_module(out)
        total += t.done
        left += t.left
        if "--check" not in flags:
            path.write_text(out.code, "utf-8")
        print(f"{path}: {t.done} rewritten, {t.left} left as Column")
    print(f"total {total} rewritten, {left} left")


if __name__ == "__main__":
    main()
