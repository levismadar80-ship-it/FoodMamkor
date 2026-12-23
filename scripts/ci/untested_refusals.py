#!/usr/bin/env python3
"""
Module:   untested_refusals
Purpose:  Fail when a place where the server refuses a request, or refuses to
          start, was not executed by any test in the run just measured. A
          coverage percentage cannot see this: one deleted check moves it by
          0.001.
Touches:  reads backend/app and a coverage data file. Writes nothing.
Does NOT: prove that a test would notice the check being removed, only that a
          test reached it. Mutation runs do that for a few files
          (scripts/mutation/run.sh). It also cannot see a status held in a
          variable (`status_code=code`), a refusal raised by a library, or a
          refusal built by a helper in a way other than the three below.
Related:  .github/workflows/pr-checks.yml, job `pytest`: runs after the shards'
          coverage is combined. The whole-suite floor (89) is there too.
History:  MEH-4467 (creation: 34 of 147 refusals had never run in a test).

What counts as a refusal:
  - HTTPException / JSONResponse / Response / PlainTextResponse with status
    401, 403, 429 or 503;
  - `raise helper(...)`, where some function named `helper` returns one;
  - `raise NAME`, where NAME was assigned one in the same file;
  - `raise RuntimeError(...)` in config.py and startup.py (the server stops).

A refusal no test can reach takes `guard-ok: <reason>` in a comment inside the
statement or on the line above it.

Usage, from the repo root, after a full pytest run with --cov=backend/app:
  backend/.venv/bin/python scripts/ci/untested_refusals.py [--data .coverage]
"""

from __future__ import annotations

import argparse
import ast
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
APP = "backend/app"
REFUSALS = {401, 403, 429, 503}
RESPONSES = {"HTTPException", "JSONResponse", "Response", "PlainTextResponse"}
STOPS_THE_SERVER = {f"{APP}/config.py", f"{APP}/startup.py"}
ESCAPE = re.compile(r"#.*guard-ok:\s*\S+")
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
SIMPLE = (ast.Raise, ast.Return, ast.Assign, ast.AnnAssign, ast.Expr)


def _name(node: ast.AST) -> str:
    """The last part of `a.b.name`, or of `name`."""
    return getattr(node, "attr", None) or getattr(node, "id", "")


def _status(node: ast.AST | None) -> int | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, int):
        return node.value
    found = re.match(r"HTTP_(\d{3})_", _name(node)) if node is not None else None
    return int(found.group(1)) if found else None


def _is_refusal(node: ast.AST) -> bool:
    if not isinstance(node, ast.Call) or _name(node.func) not in RESPONSES:
        return False
    given = next((k.value for k in node.keywords if k.arg == "status_code"), None)
    if given is None and node.args:
        # HTTPException(403, …); the response classes take the body first.
        first = _name(node.func) == "HTTPException"
        given = node.args[0] if first else (node.args[1:2] or [None])[0]
    return _status(given) in REFUSALS


def _holds_refusal(node: ast.AST) -> bool:
    return any(_is_refusal(part) for part in ast.walk(node))


def refusal_helpers(trees: dict[str, ast.Module]) -> set[str]:
    """Names of functions that return a refusal for the caller to raise."""
    return {
        fn.name
        for tree in trees.values()
        for fn in ast.walk(tree)
        if isinstance(fn, FUNCTIONS)
        and any(
            isinstance(part, ast.Return)
            and part.value is not None
            and _name(getattr(part.value, "func", part)) == "HTTPException"
            and _is_refusal(part.value)
            for part in ast.walk(fn)
        )
    }


def refusals_in(path: str, tree: ast.Module, helpers: set[str]) -> list[ast.stmt]:
    held = {
        _name(target)
        for node in ast.walk(tree)
        if isinstance(node, ast.Assign) and _is_refusal(node.value)
        for target in node.targets
    }
    found: list[ast.stmt] = []
    for node in ast.walk(tree):
        if not isinstance(node, SIMPLE):
            continue
        if isinstance(node, ast.Assign) and _is_refusal(node.value):
            continue  # building it is not refusing; `raise NAME` below is
        raised = node.exc if isinstance(node, ast.Raise) else None
        called = _name(raised.func) if isinstance(raised, ast.Call) else ""
        if (
            _holds_refusal(node)
            or called in helpers
            or (isinstance(raised, ast.Name) and raised.id in held)
            or (called == "RuntimeError" and path in STOPS_THE_SERVER)
        ):
            found.append(node)
    return found


def untested(
    sources: dict[str, str], executed: dict[str, set[int]]
) -> tuple[int, list[str]]:
    """(how many refusals there are, one `file:line  code` per unreached one)."""
    trees = {path: ast.parse(text) for path, text in sources.items()}
    helpers = refusal_helpers(trees)
    total, missed = 0, []
    for path, tree in sorted(trees.items()):
        lines = sources[path].splitlines()
        for node in refusals_in(path, tree, helpers):
            total += 1
            end = node.end_lineno or node.lineno
            if executed.get(path, set()) & set(range(node.lineno, end + 1)):
                continue
            if any(ESCAPE.search(x) for x in lines[max(node.lineno - 2, 0) : end]):
                continue
            missed.append(f"{path}:{node.lineno}  {ast.unparse(node)[:110]}")
    return total, missed


def read_executed(data_file: str) -> dict[str, set[int]]:
    from coverage import CoverageData

    data = CoverageData(basename=data_file)
    data.read()
    return {
        name[name.index(f"{APP}/") :]: set(data.lines(name) or ())
        for name in data.measured_files()
        if f"{APP}/" in name
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=".coverage")
    args = parser.parse_args(argv)
    executed = read_executed(args.data) if Path(args.data).exists() else {}
    if not executed:
        print(f"::error::no coverage of {APP} in {args.data}, so nothing was checked")
        return 1
    sources = {
        p.relative_to(REPO).as_posix(): p.read_text(encoding="utf-8")
        for p in (REPO / APP).rglob("*.py")
    }
    total, missed = untested(sources, executed)
    if not total:
        print("::error::found no refusals at all, so this check is broken")
        return 1
    print(
        f"untested-refusals: {total} places refuse, {len(missed)} never run in a test"
    )
    for spot in missed:
        print(f"  {spot}")
    if missed:
        print(
            "::error::A refusal no test reaches can be deleted with every test "
            "green. Add a test that is refused there (examples: "
            "tests/test_refusals_out_of_reach.py), or write `guard-ok: <reason>` on it "
            "when no test can reach it."
        )
    return 1 if missed else 0


if __name__ == "__main__":
    sys.exit(main())
