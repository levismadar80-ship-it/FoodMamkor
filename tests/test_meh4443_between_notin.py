"""MEH-4443: two Postgres «Don't Do This» traps stay out of the queries.

1. BETWEEN on a timestamp. BETWEEN includes both ends, so a range like
   «Monday BETWEEN Tuesday 00:00» counts an instant at exactly midnight in two
   ranges. Half-open `>= start AND < end` is the safe form. BETWEEN on a
   `date` column is fine (a whole day is the unit), and that is every use
   today (RescueOffer.date).
2. NOT IN. `x NOT IN (...)` is never true for a row whose x is NULL, and is
   never true for any row when the list or subquery holds a NULL. So the
   column must be NOT NULL, and a subquery needs a written reason why it can
   hold no NULL.

Audited 15/12/2026: 7 BETWEEN (all on dates), 6 NOT IN (all on NOT NULL
columns; two subqueries, both NULL-free). Nothing needed fixing; this test
keeps it that way. It reads source for the call shape (no test can run every
query) and resolves each column through the real models.
https://wiki.postgresql.org/wiki/Don%27t_Do_This
"""

import ast
from pathlib import Path

from sqlalchemy import DateTime

ROOT = Path(__file__).resolve().parents[1] / "backend"
SOURCES = sorted(
    p
    for d in ("app", "scripts")
    for p in (ROOT / d).rglob("*.py")
    if "__pycache__" not in p.parts
)

# file -> (number of NOT IN subqueries in it, why none can yield NULL).
SUBQUERY_REASONS = {
    "app/services/rescue_digest.py": (1, "selects ProducerLocation.id, a primary key"),
    "app/services/product_order_unreached_alert.py": (
        1,
        "selects ProductOrderNotification.order_id, a NOT NULL column",
    ),
    "app/services/order_mark_reminder.py": (
        1,
        "selects BusinessBilling.producer_id, a primary key",
    ),
    "app/services/draft_twins.py": (1, "selects User.producer_id filtered isnot(None)"),
    "app/services/retention_messages.py": (1, "selects CatalogSyncRun.id, a primary key"),
}


def _models():
    import app.models  # noqa: F401 — registers every mapper
    from app.database import Base

    return {mp.class_.__name__: mp.class_ for mp in Base.registry.mappers}


def _sites(method_names):
    """(path, lineno, Model, attr, call) for `Model.attr.<method>(...)`,
    including `~Model.attr.in_(...)` when 'not_in' is asked for."""
    for path in SOURCES:
        tree = ast.parse(path.read_text(encoding="utf-8"))
        negated = {
            id(n.operand)
            for n in ast.walk(tree)
            if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.Invert)
        } | {
            id(n.args[0])
            for n in ast.walk(tree)
            if isinstance(n, ast.Call)
            and _name(n.func) == "not_"
            and len(n.args) == 1
        }
        assigned = {
            t.id: n.value
            for n in ast.walk(tree)
            if isinstance(n, ast.Assign)
            for t in n.targets
            if isinstance(t, ast.Name)
        }
        for node in ast.walk(tree):
            if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)):
                continue
            meth = node.func.attr
            if meth == "in_" and id(node) in negated:
                meth = "not_in"
            if meth not in method_names:
                continue
            recv = node.func.value
            if isinstance(recv, ast.Attribute) and isinstance(recv.value, ast.Name):
                # A query bound to a name first (`ids = db.query(...)`) is
                # read through the assignment.
                if node.args and isinstance(node.args[0], ast.Name):
                    node.bound = assigned.get(node.args[0].id)
                yield path.relative_to(ROOT).as_posix(), node.lineno, recv.value.id, recv.attr, node


def _name(func):
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return ""


def test_no_query_shape_this_guard_cannot_read():
    """The checks above read `Model.col.method(...)`. The function form
    `between(col, a, b)` and raw SQL text with BETWEEN / NOT IN would pass
    them unseen, so they are refused outright (none exist today)."""
    import re

    sql = re.compile(r"\b(BETWEEN|NOT\s+IN)\b", re.IGNORECASE)
    bad = []
    for path in SOURCES:
        rel = path.relative_to(ROOT).as_posix()
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            if isinstance(node.func, ast.Name) and node.func.id == "between":
                bad.append(f"{rel}:{node.lineno} between(...)")
            if (
                isinstance(node.func, ast.Attribute)
                and node.func.attr == "between"
                and isinstance(node.func.value, ast.Name)
                and node.func.value.id in {"sa", "sqlalchemy"}
            ):
                bad.append(f"{rel}:{node.lineno} sa.between(...)")
            if _name(node.func) == "text":
                for arg in node.args:
                    for c in ast.walk(arg):
                        if isinstance(c, ast.Constant) and isinstance(c.value, str):
                            if sql.search(c.value):
                                bad.append(f"{rel}:{node.lineno} text(...)")
    assert bad == [], "write it as Model.col.between / .notin_ so the checks see it"


def _column(models, model, attr):
    cls = models.get(model)
    if cls is None or attr not in cls.__table__.c:
        return None
    return cls.__table__.c[attr]


def test_the_probe_sees_the_known_sites():
    # Control: an empty walk would make both checks below pass.
    between = list(_sites({"between"}))
    not_in = list(_sites({"notin_", "not_in"}))
    assert len(between) >= 7
    assert len(not_in) >= 6


def test_between_is_never_on_a_timestamp():
    models = _models()
    bad, unresolved = [], []
    for path, line, model, attr, _ in _sites({"between"}):
        col = _column(models, model, attr)
        if col is None:
            unresolved.append(f"{path}:{line} {model}.{attr}")
        # UtcDateTime (MEH-4443 C3) is a TypeDecorator over DateTime.
        elif isinstance(getattr(col.type, "impl", col.type), DateTime):
            bad.append(f"{path}:{line} {model}.{attr}")
    assert bad == [], "use >= start AND < end on a timestamp, not BETWEEN"
    assert unresolved == []


def test_not_in_is_only_on_not_null_columns():
    models = _models()
    bad, unresolved = [], []
    for path, line, model, attr, _ in _sites({"notin_", "not_in"}):
        col = _column(models, model, attr)
        if col is None:
            unresolved.append(f"{path}:{line} {model}.{attr}")
        elif col.nullable:
            bad.append(f"{path}:{line} {model}.{attr} is nullable")
    assert bad == [], "NOT IN drops NULL rows; filter them explicitly or use NOT EXISTS"
    assert unresolved == []


def _is_subquery(arg):
    names = {n.attr for n in ast.walk(arg) if isinstance(n, ast.Attribute)}
    names |= {n.id for n in ast.walk(arg) if isinstance(n, ast.Name)}
    return bool(names & {"query", "select", "subquery", "scalar_subquery"})


def test_a_not_in_subquery_has_a_written_reason():
    found = {}
    for path, line, *_rest, call in _sites({"notin_", "not_in"}):
        arg = getattr(call, "bound", None) or (call.args[0] if call.args else None)
        if arg is not None and _is_subquery(arg):
            found.setdefault(path, []).append(line)
    counts = {path: len(lines) for path, lines in found.items()}
    expected = {path: n for path, (n, _why) in SUBQUERY_REASONS.items()}
    assert counts == expected, (
        "a NOT IN subquery was added or removed: write (or drop) its reason "
        "why it can hold no NULL in SUBQUERY_REASONS"
    )
