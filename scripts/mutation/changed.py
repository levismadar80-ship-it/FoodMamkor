"""
Module:   changed (mutation)
Purpose:  List the mutants that belong to what a branch changed, so a PR checks
          its own functions (minutes) and the monthly job checks the whole set.
Touches:  reads git, [tool.mutmut] only_mutate in backend/pyproject.toml and
          backend/mutants/**/*.meta; writes the key list to --out.
Does NOT: run anything (drive.py does), and does not see a test or another
          file that the branch weakened: only the monthly whole run does.
Related:  scripts/mutation/run.sh (--changed), drive.py and report.py (--only),
          docs/research/mutation-testing.md «On a PR: what changed».
History:  Refs MEH-4448 (creation, 27/12/2026; Sapir approved the scope).

Two versions of a file are compared as syntax trees, so a comment, a docstring
or a move changes nothing. A changed function or method brings its own mutants.
A change that can reach a function whose own text stayed the same brings the
whole file: a constant, a class attribute, an import removed or bound to a
name already in use, a function or method removed or renamed. A file that
cannot be read at the base (new, renamed) is checked whole too.
"""

from __future__ import annotations

import argparse
import ast
import json
import subprocess
import sys
import tomllib
from pathlib import Path

FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)
MARK = "__mutmut_"


def _without_docstrings(tree: ast.Module) -> ast.Module:
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, *FUNCTION)) and node.body:
            first = node.body[0]
            if (
                isinstance(first, ast.Expr)
                and isinstance(first.value, ast.Constant)
                and isinstance(first.value.value, str)
            ):
                node.body = node.body[1:]
    return tree


def _parts(source: str) -> tuple[dict[str, list[str]], list[str], dict[str, str]]:
    """Functions by mutmut's mangled name, everything outside them, imports."""
    functions: dict[str, list[str]] = {}
    outside: list[str] = []
    imports: dict[str, str] = {}
    for node in _without_docstrings(ast.parse(source)).body:
        if isinstance(node, FUNCTION):
            functions.setdefault(f"x_{node.name}", []).append(ast.dump(node))
        elif isinstance(node, ast.ClassDef):
            methods = [n for n in node.body if isinstance(n, FUNCTION)]
            for m in methods:
                name = f"xǁ{node.name}ǁ{m.name}"
                functions.setdefault(name, []).append(ast.dump(m))
            node.body = [n for n in node.body if n not in methods]
            outside.append(ast.dump(node))
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            origin = f"{getattr(node, 'level', 0)}:{getattr(node, 'module', '')}"
            for a in node.names:
                imports[a.asname or a.name] = f"{origin}:{a.name}"
        else:
            outside.append(ast.dump(node))
    return functions, outside, imports


def _bound_twice(source: str) -> set[str]:
    """Imported names the file also binds in another way or imports twice: there
    the order of the lines decides, and _parts does not keep it."""
    imported: list[str] = []
    others: set[str] = set()
    for node in ast.parse(source).body:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            imported += [a.asname or a.name for a in node.names]
        elif isinstance(node, (ast.ClassDef, *FUNCTION)):
            others.add(node.name)
        else:
            for n in ast.walk(node):
                if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
                    others.add(n.id)
                elif isinstance(n, ast.alias):
                    others.add(n.asname or n.name)
    return {n for n in imported if n in others or imported.count(n) > 1}


def changed_functions(old: str, new: str) -> set[str] | None:
    """Mangled names of the functions that differ; None = the whole file."""
    old_fns, old_outside, old_imports = _parts(old)
    new_fns, new_outside, new_imports = _parts(new)
    kept = {name: new_imports.get(name) for name in old_imports}
    if old_outside != new_outside or kept != old_imports:
        return None
    # A removed or renamed function has no mutants left to pick, and whoever
    # called it (`self.days()`) now gets something else.
    if old_fns.keys() - new_fns.keys() or _bound_twice(old) or _bound_twice(new):
        return None
    # A name that came, and that an unchanged function uses, now means
    # something else there (an import over a constant or a built-in, a method
    # over an inherited one).
    came = (new_imports.keys() - old_imports.keys()) | {
        name.removeprefix("x_").rsplit("ǁ", 1)[-1]
        for name in new_fns.keys() - old_fns.keys()
    }
    same = [c for name, c in new_fns.items() if old_fns.get(name) == c]
    used = {f"{field}='{name}'" for name in came for field in ("id", "attr")}
    if any(u in code for u in used for c in same for code in c):
        return None
    return {name for name, code in new_fns.items() if old_fns.get(name) != code}


def select(keys: list[str], functions: set[str] | None) -> list[str]:
    if functions is None:
        return keys
    return [k for k in keys if k.rsplit(MARK, 1)[0].rsplit(".", 1)[-1] in functions]


def _at(root: Path, ref: str, path: str) -> str | None:
    r = subprocess.run(
        ["git", "-C", str(root), "show", f"{ref}:{path}"],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    return r.stdout if r.returncode == 0 else None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, required=True)
    ap.add_argument("--base", required=True, help="compared from its merge base")
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(argv)

    base = subprocess.run(
        ["git", "-C", str(a.root), "merge-base", a.base, "HEAD"],
        capture_output=True,
        text=True,
    ).stdout.strip()
    if not base:
        print(f"MUTATION RUN FAILED: no merge base with {a.base} (git fetch it first)")
        return 2
    backend = a.root / "backend"
    config = tomllib.loads((backend / "pyproject.toml").read_text(encoding="utf-8"))
    picked: list[str] = []
    total = 0
    print(f"SCOPE: what changed since {base[:9]} in the money-and-permissions set")
    for rel in config["tool"]["mutmut"]["only_mutate"]:
        meta = backend / "mutants" / f"{rel}.meta"
        if not meta.exists():
            print(f"MUTATION RUN FAILED: no mutants were made for {rel}")
            return 2
        codes = json.loads(meta.read_text(encoding="utf-8"))["exit_code_by_key"]
        total += len(codes)
        old = _at(a.root, base, f"backend/{rel}")
        new = (backend / rel).read_text(encoding="utf-8")
        if old == new:
            continue
        functions = None if old is None else changed_functions(old, new)
        mine = select(list(codes), functions)
        picked += mine
        what = (
            "the whole file"
            if functions is None
            else ", ".join(sorted(functions)) or "no function changed"
        )
        print(f"SCOPE: {rel}: {what} ({len(mine)} mutants)")
    print(f"SCOPE: {len(picked)} of {total} mutants")
    a.out.write_text("\n".join(picked), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
