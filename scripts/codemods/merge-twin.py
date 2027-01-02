"""
Module:   merge-twin
Purpose:  Replace a private copy of a Python function with an import of the one
          that stays. Refuses unless the two bodies are the same code (docstring
          and comments aside), so it can never change what the app does.
Touches:  the file that holds the copy.
Does NOT: move the function that stays, or fix another file that imports the
          copy by name: it prints those, to change by hand.

USAGE  (paths relative to backend/, names are module.path:function)
  python3 scripts/codemods/merge-twin.py app.utils.sql:escape_like \\
      app.services.image_refs:_escape_like [more copies…]
  python3 scripts/codemods/merge-twin.py --self-test
"""

from __future__ import annotations

import ast
import re
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2] / "backend"


def find(tree: ast.Module, name: str) -> ast.FunctionDef:
    for n in tree.body:
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name == name:
            return n
    raise SystemExit(f"no top-level function {name}")


def shape(fn: ast.FunctionDef) -> str:
    body = fn.body[1:] if ast.get_docstring(fn) else fn.body
    return ast.dump(ast.Module(body, [])) + ast.dump(fn.args) + type(fn).__name__


def free_names(fn: ast.FunctionDef) -> set[str]:
    return {n.id for n in ast.walk(fn) if isinstance(n, ast.Name)}


def origins(tree: ast.Module) -> dict[str, str]:
    """Where each imported or assigned top-level name comes from, so a same
    body that reads a different global is not taken for a copy."""
    out: dict[str, str] = {}
    for n in tree.body:
        if isinstance(n, ast.ImportFrom):
            for a in n.names:
                out[a.asname or a.name] = f"{n.module}.{a.name}"
        elif isinstance(n, ast.Import):
            for a in n.names:
                out[a.asname or a.name] = a.name
        elif isinstance(n, ast.Assign):
            for t in n.targets:
                if isinstance(t, ast.Name):
                    out[t.id] = "= " + ast.dump(n.value)
    return out


def merge(keep_src: str, keep: str, src: str, name: str, module: str) -> str:
    kt, t = ast.parse(keep_src), ast.parse(src)
    kf, f = find(kt, keep), find(t, name)
    if shape(kf) != shape(f):
        raise SystemExit(f"{name} and {keep} are not the same code")
    ko, o = origins(kt), origins(t)
    for used in free_names(f):
        a, b = ko.get(used), o.get(used)
        if b == f"{module}.{used}":
            continue  # the copy already reads the global of the one that stays
        if a != b and not {a, b} <= {None, *_same(a, b)}:
            raise SystemExit(f"{name}: `{used}` is {b} here and {a} in {module}")
    lines = src.splitlines(keepends=True)
    start = min([f.lineno, *(d.lineno for d in f.decorator_list)]) - 1
    spans = [
        (n.lineno - 1, n.col_offset, n.end_col_offset)
        for n in ast.walk(t)
        if isinstance(n, ast.Name) and n.id == name
        and not start < n.lineno <= (f.end_lineno or 0)
    ]
    for ln, a, b in sorted(spans, reverse=True):
        raw = lines[ln].encode()
        lines[ln] = (raw[:a] + keep.encode() + raw[b:]).decode()
    del lines[start : f.end_lineno]
    head = ast.parse(src).body
    last = max(n.end_lineno or 0 for n in head if isinstance(n, (ast.Import, ast.ImportFrom)))
    if o.get(keep) != f"{module}.{keep}":
        lines.insert(last, f"from {module} import {keep}\n")
    out = "".join(lines)
    ast.parse(out)
    return out


def _same(a: str | None, b: str | None) -> set[str | None]:
    """A type used only in an annotation may come from two re-exports."""
    if a and b and a.rsplit(".", 1)[-1] == b.rsplit(".", 1)[-1]:
        return {a, b}
    return set()


def self_test() -> int:
    keep = "import math\n\ndef one(x):\n    '''doc'''\n    return math.floor(x)\n"
    copy = "import math\nY = 1\n\ndef _mine(x):\n    return math.floor(x)\n\nZ = _mine(Y), 'א', _mine(2)\n"
    out = merge(keep, "one", copy, "_mine", "app.k")
    ok = "def _mine" not in out and "one(Y), 'א', one(2)" in out and "from app.k import one" in out
    for bad in (copy.replace("floor", "ceil"), copy.replace("import math", "import cmath as math")):
        try:
            merge(keep, "one", bad, "_mine", "app.k")
            ok = False
        except SystemExit:
            pass
    print("merge-twin self-test:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


def main(argv: list[str]) -> int:
    if argv == ["--self-test"]:
        return self_test()
    module, keep = argv[0].split(":")
    keep_src = (BACKEND / (module.replace(".", "/") + ".py")).read_text()
    for item in argv[1:]:
        mod, name = item.split(":")
        path = BACKEND / (mod.replace(".", "/") + ".py")
        path.write_text(merge(keep_src, keep, path.read_text(), name, module))
        print(f"{mod}.{name} -> {module}.{keep}")
        left = subprocess.run(
            ["git", "grep", "-nE", rf"\b{re.escape(name)}\b", "--", "backend/app", "backend/scripts", "scripts", "tests"],
            cwd=BACKEND.parent, capture_output=True, text=True, check=False,
        ).stdout.splitlines()
        stem = mod.rsplit(".", 1)[-1]
        for line in left:  # a multi-line import names the module on another line
            if stem in (BACKEND.parent / line.split(":", 1)[0]).read_text():
                print("  BY HAND", line[:160])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
