"""
Module:   test_honesty
Purpose:  Find tests that can pass without checking anything: a pytest test
          with no verification, a skip/xfail without a card, a non-strict
          xfail, a focused (`.only`) or skipped vitest test without a card, an
          assert that cannot fail, a status check that takes both a success and
          a refusal, and a clock read while the test file is imported.
Touches:  reads tests/**/*.py and frontend/__tests__/** only.
Does NOT: judge whether an assertion is strong — mutation testing does that
          (scripts/mutation/run.sh). Does not see vitest tests with no
          `expect`: vitest's own `expect.requireAssertions` fails those at run
          time (frontend/vitest.config.js).
Related:  scripts/checks/test-honesty-guard.sh (the guard),
          scripts/checks/test-honesty-baseline.txt (findings that predate it),
          tests/test_meh3295_test_honesty.py (self-test on real repo files).
History:  MEH-3295 (creation); MEH-4467 (always-true, mixed-status,
          clock-at-import).

A finding has a stable key `<kind> <file>::<test>` so the baseline survives
line moves. Escape hatch on the def line or within its body:
`# no-assert: <reason>` (a test whose whole point is "does not raise").

`clock-at-import`: a date read when the file is imported (a module constant, a
decorator, a default) and used when the test runs is a day old if the suite
crosses midnight in Israel between the two. Read it inside the test. A file
that holds under that was run so (imported 23:20, run after 00:00) before it
went into the baseline.
"""

from __future__ import annotations

import ast
import re
import sys
import warnings
from pathlib import Path

# A test file's own invalid escape sequences are not this scan's business.
warnings.simplefilter("ignore", SyntaxWarning)

# `pytest.approx` is not here: alone it compares nothing, it only builds a value.
VERIFY_NAMES = {"raises", "warns", "fail", "deprecated_call", "expect"}
# By name, only `assert…` / `expect…` followed by `_` or a capital
# (`assert_called_once`, `assertEqual`, `expect_ok`). `check_*` / `verify_*`
# are product names as often as checks (`verify_token`), so they count only as
# a helper in the same file that really asserts (`_verifying_helpers`).
# Measured 18/11: dropping them added no finding over tests/.
VERIFY_PREFIX = re.compile(r"^_?(?:assert|expect)(?:_|[A-Z])|^_?assert$")
CARD = re.compile(r"MEH-\d+")
NO_ASSERT_OK = re.compile(r"#\s*no-assert:\s*\S")


def _call_name(node: ast.Call) -> str:
    f = node.func
    if isinstance(f, ast.Attribute):
        return f.attr
    if isinstance(f, ast.Name):
        return f.id
    return ""


def _verifies_directly(fn: ast.AST, helpers: set[str]) -> bool:
    for n in ast.walk(fn):
        if isinstance(n, (ast.Assert, ast.Raise)):
            return True
        if isinstance(n, ast.Call):
            name = _call_name(n)
            if name in VERIFY_NAMES or VERIFY_PREFIX.search(name) or name in helpers:
                return True
    return False


def _verifying_helpers(tree: ast.Module) -> set[str]:
    """Module functions (incl. methods) that verify, to a fixed point."""
    funcs = [
        n
        for n in ast.walk(tree)
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
        and not n.name.startswith("test")
    ]
    helpers: set[str] = set()
    changed = True
    while changed:
        changed = False
        for f in funcs:
            if f.name not in helpers and _verifies_directly(f, helpers):
                helpers.add(f.name)
                changed = True
    return helpers


CLOCK_NAMES = {
    "israel_today",
    "israel_now",
    "israel_days_ago",
    "utc_now",
    "utcnow",
    "today",
    "now",
}


def _run_at_import(node: ast.AST):
    """Every node that runs when the file is imported: not a function's body,
    but its decorators and defaults are."""
    for child in ast.iter_child_nodes(node):
        if isinstance(child, ast.Lambda):
            continue
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
            args = child.args
            for early in [*child.decorator_list, *args.defaults, *args.kw_defaults]:
                if early is not None:
                    yield early
                    yield from _run_at_import(early)
            continue
        yield child
        yield from _run_at_import(child)


def _reads_clock(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and _call_name(node) in CLOCK_NAMES


def _clock_at_import(tree: ast.Module) -> list[tuple[str, int]]:
    """(source, line) of each clock read at import, also through a helper of
    this file."""
    helpers = {
        f.name
        for f in ast.walk(tree)
        if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef))
        and any(_reads_clock(n) for n in ast.walk(f))
    }
    out = []
    for n in _run_at_import(tree):
        by_helper = (
            isinstance(n, ast.Call)
            and isinstance(n.func, ast.Name)
            and n.func.id in helpers
        )
        if _reads_clock(n) or by_helper:
            out.append((" ".join(ast.unparse(n).split())[:80], n.lineno))
    return out


def _is_true(node: ast.expr) -> bool:
    return isinstance(node, ast.Constant) and bool(node.value)


def _cannot_fail(test: ast.expr) -> bool:
    """`assert True`, `assert (x, "msg")`, `x or True`, `len(x) >= 0`."""
    if _is_true(test) or (isinstance(test, ast.Tuple) and test.elts):
        return True
    if isinstance(test, ast.BoolOp) and isinstance(test.op, ast.Or):
        return any(_is_true(v) for v in test.values)
    if isinstance(test, ast.Compare) and isinstance(test.ops[0], ast.GtE):
        zero = test.comparators[0]
        counted = isinstance(test.left, ast.Call) and _call_name(test.left) in {
            "len",
            "count",
        }
        return counted and isinstance(zero, ast.Constant) and zero.value == 0
    return False


def _mixed_status(test: ast.expr) -> bool:
    """`resp.status_code in (200, 422)`: a refusal for any reason passes as the
    success, so the asserts after it may hold without the code having run."""
    if not (
        isinstance(test, ast.Compare)
        and isinstance(test.ops[0], ast.In)
        and "status" in ast.unparse(test.left)
        and isinstance(test.comparators[0], (ast.Tuple, ast.List, ast.Set))
    ):
        return False
    codes = [
        e.value
        for e in test.comparators[0].elts
        if isinstance(e, ast.Constant) and isinstance(e.value, int)
    ]
    return any(c < 400 for c in codes) and any(c >= 400 for c in codes)


def _marker_text(dec: ast.expr, src: str) -> str:
    return ast.get_source_segment(src, dec) or ""


def _kw(dec: ast.Call, name: str) -> ast.expr | None:
    for k in dec.keywords:
        if k.arg == name:
            return k.value
    return None


SKIP_MARK = re.compile(r"\bmark\.(skip|skipif|xfail)\b")


def _near(lines: list[str], first: int, last: int) -> str:
    """Source lines first-1 .. last+1 (1-based), where a card may be written."""
    return "\n".join(lines[max(0, first - 2) : last + 1])


def _check_markers(decs, src, lines, key, out) -> None:
    for dec in decs:
        text = _marker_text(dec, src)
        if not SKIP_MARK.search(text):
            continue
        if not CARD.search(_near(lines, dec.lineno, dec.end_lineno or dec.lineno)):
            out.append((f"skip-no-card {key}", dec.lineno))
        if "xfail" in text:
            strict = _kw(dec, "strict") if isinstance(dec, ast.Call) else None
            if not (isinstance(strict, ast.Constant) and strict.value is True):
                out.append((f"xfail-not-strict {key}", dec.lineno))


def _tests(body, prefix: str = ""):
    """(qualified name, node, enclosing class decorators) for every test."""
    for n in body:
        if isinstance(n, ast.ClassDef):
            yield from _tests(n.body, f"{prefix}{n.name}.")
        elif isinstance(
            n, (ast.FunctionDef, ast.AsyncFunctionDef)
        ) and n.name.startswith("test"):
            yield f"{prefix}{n.name}", n


def scan_python(path: Path, rel: str) -> list[tuple[str, int]]:
    src = path.read_text(encoding="utf-8")
    try:
        tree = ast.parse(src)
    except SyntaxError:
        return []
    lines = src.splitlines()
    helpers = _verifying_helpers(tree)
    out: list[tuple[str, int]] = []
    # Module-wide skip: `pytestmark = pytest.mark.skip(...)` (or a list of marks).
    for n in tree.body:
        if isinstance(n, ast.Assign) and any(
            isinstance(t, ast.Name) and t.id == "pytestmark" for t in n.targets
        ):
            elts = (
                n.value.elts
                if isinstance(n.value, (ast.List, ast.Tuple))
                else [n.value]
            )
            _check_markers(elts, src, lines, f"{rel}::pytestmark", out)
    # Class-wide skip: a decorator on the class.
    for n in ast.walk(tree):
        if isinstance(n, ast.ClassDef):
            _check_markers(n.decorator_list, src, lines, f"{rel}::{n.name}", out)
    for source, line in _clock_at_import(tree):
        out.append((f"clock-at-import {rel}::{source}", line))
    for qual, node in _tests(tree.body):
        key = f"{rel}::{qual}"
        for a in ast.walk(node):
            if isinstance(a, ast.Assert) and _cannot_fail(a.test):
                out.append((f"always-true {key}", a.lineno))
            if isinstance(a, ast.Assert) and _mixed_status(a.test):
                out.append((f"mixed-status {key}", a.lineno))
        body_text = "\n".join(lines[node.lineno - 1 : node.end_lineno or node.lineno])
        if not _verifies_directly(node, helpers) and not NO_ASSERT_OK.search(body_text):
            out.append((f"no-verify {key}", node.lineno))
        _check_markers(node.decorator_list, src, lines, key, out)
        # Imperative skip inside the test: `pytest.skip("...")` / `pytest.xfail(...)`.
        for c in ast.walk(node):
            if (
                isinstance(c, ast.Call)
                and isinstance(c.func, ast.Attribute)
                and c.func.attr in {"skip", "xfail"}
                and isinstance(c.func.value, ast.Name)
                and c.func.value.id == "pytest"
                and not CARD.search(_near(lines, c.lineno, c.end_lineno or c.lineno))
            ):
                out.append((f"skip-no-card {key}", c.lineno))
    return out


JS_FOCUS = re.compile(r"\b(?:it|test|describe)\.only\b")
# .skip / .todo / .skipIf / .runIf, also chained (.skip.each, .skipIf(x)(...)).
JS_SKIP = re.compile(r"\b(?:it|test|describe)\.(?:skip|todo|skipIf|runIf)\b")
JS_TITLE = re.compile(r"([\"'`])(.*?)\1")


def scan_js(path: Path, rel: str) -> list[tuple[str, int]]:
    out: list[tuple[str, int]] = []
    lines = path.read_text(encoding="utf-8").splitlines()
    for i, line in enumerate(lines, 1):
        if line.lstrip().startswith(("//", "*", "/*")):
            continue  # a comment that mentions `test.skip` is not a skip
        if JS_FOCUS.search(line):
            out.append((f"only {rel}:{i}", i))
        m = JS_SKIP.search(line)
        if m:
            near = "\n".join(lines[max(0, i - 2) : i])  # this line or the one above
            if not CARD.search(near):
                # Title on this line or the next (a title wrapped by prettier).
                t = JS_TITLE.search(line[m.end() :]) or (
                    JS_TITLE.search(lines[i]) if i < len(lines) else None
                )
                title = t.group(2)[:80] if t else line.strip()[:80]
                out.append((f"skip-no-card {rel}::{title}", i))
    return out


def scan(root: Path) -> list[tuple[str, str, int]]:
    """[(key, rel_path, line)] over the whole repo, sorted."""
    found: list[tuple[str, str, int]] = []
    # MEH-3540: a split test module keeps its tests in `_test_<stem>__pNN.py`
    # parts (collected through the `test_<stem>.py` aggregator) — scan both.
    for p in sorted((root / "tests").rglob("*.py")):
        if not re.match(r"_?test_.+\.py$", p.name):
            continue
        rel = p.relative_to(root).as_posix()
        found += [(k, rel, ln) for k, ln in scan_python(p, rel)]
    js_root = root / "frontend" / "__tests__"
    for p in sorted(js_root.rglob("*")):
        if p.suffix in {".js", ".jsx", ".ts", ".tsx", ".mjs"} and p.is_file():
            rel = p.relative_to(root).as_posix()
            found += [(k, rel, ln) for k, ln in scan_js(p, rel)]
    return found


def main(argv: list[str]) -> int:
    root = Path(argv[1])
    baseline_path = Path(argv[2])
    baseline = {
        line.strip()
        for line in baseline_path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    }
    grown: list[str] = []
    if len(argv) > 3:  # the baseline as it is on the base branch
        base = {
            line.strip()
            for line in Path(argv[3]).read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.startswith("#")
        }
        grown = sorted(baseline - base)
        for k in grown:
            print(
                f"baseline grew: {k} — fix the test instead (the baseline only shrinks)"
            )
    found = scan(root)
    keys = {k for k, _, _ in found}
    new = [(k, f, ln) for k, f, ln in found if k not in baseline]
    for k, f, ln in new:
        kind = k.split(" ", 1)[0]
        print(f"{f}:{ln}: {kind} — {k}")
    stale = sorted(baseline - keys)
    for k in stale:
        print(f"{baseline_path}:1: baseline line no longer found, delete it: {k}")
    print(
        f"test-honesty: {len(found)} findings, {len(found) - len(new)} in baseline, {len(new)} new"
    )
    return 1 if new or grown or stale else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
