#!/usr/bin/env python3
"""Run only the tests that a change can affect — one command for every thread.

    python scripts/test_related.py              # files changed vs origin/staging + working tree
    python scripts/test_related.py a.py b.jsx   # these files
    python scripts/test_related.py --list       # print the tests, run nothing

Frontend: `vitest related --run <files>` (vitest walks the import graph itself).
Backend: the import graph of `backend/app` is read with `ast`; a test is related
when it imports a changed module or a module that imports one (`--deep`: any
module that reaches it, however far). A changed test file always runs. Changed `scripts/checks/*` runs the repo
guards. A file that can read an environment variable (a script and a workflow
too) runs the tests of the two lists of variables. Anything else (docs) runs nothing and
says so.

Why not pytest-testmon: it needs a full coverage run first, kept per machine,
and every thread starts in a fresh container (MEH-4453).
"""

from __future__ import annotations

import argparse
import ast
import os
import subprocess
import sys
import warnings
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "backend" / "app"
TESTS = ROOT / "tests"
FRONTEND = ROOT / "frontend"
# Under frontend/, everything JS/TS/JSON is source except these (E2E specs run
# in Playwright, not vitest; the rest is not imported by app code).
FRONT_SKIP = ("e2e/", "public/", "qa-artifacts/", "scripts/", "node_modules/", ".next/")
FRONT_EXT = (".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".json")
ENV_TESTS = ("tests/test_meh3598_env_map.py", "tests/test_meh4234_env_registry.py")
ENV_SCRIPT_ROOTS = ("scripts/", "backend/scripts/", ".github/scripts/")


def changed_files() -> list[str]:
    out: set[str] = set()
    for cmd in (
        ["git", "diff", "--name-only", "origin/staging...HEAD"],
        ["git", "diff", "--name-only", "HEAD"],
        ["git", "ls-files", "--others", "--exclude-standard"],
    ):
        res = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
        if res.returncode:
            print(
                f"warning: {' '.join(cmd)} failed: {res.stderr.strip()}",
                file=sys.stderr,
            )
        out.update(line for line in res.stdout.splitlines() if line)
    return sorted(out)


def module_name(path: Path) -> str:
    rel = path.relative_to(APP.parent).with_suffix("")
    parts = list(rel.parts)
    if parts[-1] == "__init__":
        parts.pop()
    return ".".join(parts)


def _is_app(name: str) -> bool:
    return name == "app" or name.startswith("app.")


def imports_of(path: Path, own: str) -> set[str]:
    """Every `app.*` module this file imports (a `from app.x import y` counts
    for both `app.x` and `app.x.y`, since y may be a submodule)."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", SyntaxWarning)
            tree = ast.parse(path.read_text(encoding="utf-8"))
    except (SyntaxError, UnicodeDecodeError):
        return set()
    found: set[str] = set()
    package = own.rsplit(".", 1)[0] if path.name != "__init__.py" else own
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found.update(a.name for a in node.names if _is_app(a.name))
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ""
            if node.level:
                anchor = package.split(".")
                anchor = anchor[: len(anchor) - (node.level - 1)]
                base = ".".join(anchor + ([base] if base else []))
            if not _is_app(base):
                continue
            found.add(base)
            found.update(f"{base}.{a.name}" for a in node.names)
    return found


def reverse_graph() -> dict[str, set[str]]:
    """module -> modules of backend/app that import it."""
    rev: dict[str, set[str]] = {}
    for path in APP.rglob("*.py"):
        mod = module_name(path)
        for dep in imports_of(path, mod):
            rev.setdefault(dep, set()).add(mod)
    return rev


# Modules that import the whole app (main, and the router list it mounts); walking through it would make every
# API test «related» to every change.
HUBS = {"app.main", "app.router_registry"}


def affected_modules(
    changed: set[str], rev: dict[str, set[str]], depth: int | None
) -> set[str]:
    """The changed modules plus the modules that import them, `depth` steps
    up the import graph (None = all the way).

    Depth 1 is the default because this codebase's graph is dense: measured
    08/12, one phone helper reaches 62 test files at depth 1, 182 at depth 2
    and 429 with no limit (through `app.schemas.schemas`, which 280 modules
    import). A test that reaches the change only from further away is not
    picked; `--deep` picks it, and CI runs the full suite either way."""
    seen = set(changed)
    frontier = set(changed)
    step = 0
    while frontier and (depth is None or step < depth):
        frontier = {
            parent
            for mod in frontier
            for parent in rev.get(mod, ())
            if parent not in seen and parent not in HUBS
        }
        seen |= frontier
        step += 1
    return seen


def reads_environment(f: str) -> bool:
    """Can this change make docs/ENVIRONMENT.md or docs/env-registry.toml stale? Their
    tests read the whole repo and import none of it, so the import graph never
    picks them: two PRs were red over them on 30/12/2026, after a run here that said all pass (MEH-4467)."""
    if f.startswith((".github/workflows/", "backend/app/", *ENV_SCRIPT_ROOTS)):
        return f.endswith((".py", ".yml", ".yaml"))
    path = ROOT / f
    return (
        f.startswith("frontend/")
        and not f[len("frontend/") :].startswith(("public/", "node_modules/", ".next/"))
        and f.endswith(FRONT_EXT[:-1])
        and path.exists()
        and "process.env" in path.read_text(encoding="utf-8", errors="ignore")
    )


def backend_tests(files: list[str], depth: int | None = 1) -> list[str]:
    changed_mods = {
        module_name(ROOT / f)
        for f in files
        if f.startswith("backend/app/") and f.endswith(".py")
    }
    picked = {
        f
        for f in files
        if f.startswith("tests/")
        and Path(f).name.startswith("test_")
        and f.endswith(".py")
        and (ROOT / f).exists()
    }
    if any(reads_environment(f) for f in files):
        picked.update(ENV_TESTS)
    if changed_mods:
        mods = affected_modules(changed_mods, reverse_graph(), depth)
        for test in TESTS.rglob("test_*.py"):
            if imports_of(test, "tests") & mods:
                picked.add(str(test.relative_to(ROOT)))
    return sorted(picked)


def frontend_files(files: list[str]) -> list[str]:
    out = []
    for f in files:
        if not f.startswith("frontend/") or not (ROOT / f).exists():
            continue
        rel = f[len("frontend/") :]
        if rel.endswith(FRONT_EXT) and not rel.startswith(FRONT_SKIP):
            out.append(rel)
    return out


def needs_full_backend(files: list[str]) -> list[str]:
    """Shared test plumbing: a change here can break any backend test."""
    return [
        f
        for f in files
        if f.startswith("tests/")
        and f.endswith(".py")
        and not Path(f).name.startswith("test_")
    ]


def to_repo_path(arg: str) -> str:
    """A path as typed (relative to where the command runs, or absolute) →
    repo-relative. Raises SystemExit for a path outside the repo."""
    path = Path(arg)
    if not path.is_absolute():
        path = Path.cwd() / path
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:
        raise SystemExit(f"not in this repo: {arg}") from None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument(
        "files",
        nargs="*",
        help="paths (relative to here, or absolute); default: what changed vs origin/staging",
    )
    ap.add_argument(
        "--list", action="store_true", help="print the related tests, run nothing"
    )
    ap.add_argument(
        "--deep",
        action="store_true",
        help="follow the whole import graph, not one step",
    )
    args = ap.parse_args()
    files = [to_repo_path(a) for a in args.files] if args.files else changed_files()
    if not files:
        print("No changed files.")
        return 0

    full_backend = needs_full_backend(files)
    py_tests = (
        ["tests/"] if full_backend else backend_tests(files, None if args.deep else 1)
    )
    fe_files = frontend_files(files)
    guards = any(f.startswith("scripts/checks/") for f in files)

    print(
        f"{len(files)} changed file(s) → "
        + (
            "the whole backend suite"
            if full_backend
            else f"{len(py_tests)} pytest file(s)"
        )
        + f", {len(fe_files)} frontend file(s) for vitest related"
        + (", repo guards" if guards else "")
    )
    if full_backend:
        print(
            f"  shared test plumbing changed ({', '.join(full_backend)}): every backend test may be affected"
        )
    if not args.deep and any(
        f.startswith(("backend/app/routers/", "backend/app/schemas/")) for f in files
    ):
        print(
            "  note: tests that reach a router only through the HTTP client are not picked; add --deep to widen"
        )
    handled = set(fe_files)
    for f in files:
        mapped = (
            (f.startswith("backend/app/") and f.endswith(".py"))
            or f.startswith(("tests/", "scripts/checks/"))
            or f[len("frontend/") :] in handled
        )
        if not mapped and f.startswith(("backend/", "frontend/")):
            print(f"  no test mapping for {f}")
    if args.list:
        for t in py_tests:
            print("  pytest ", t)
        for f in fe_files:
            print("  vitest ", f)
        return 0

    rc = 0
    if py_tests:
        python = ROOT / "backend" / ".venv" / "bin" / "python"
        cmd = [
            str(python if python.exists() else sys.executable),
            "-m",
            "pytest",
            "-q",
            *py_tests,
        ]
        rc |= subprocess.run(cmd, cwd=ROOT).returncode
    if fe_files:
        cmd = ["npx", "vitest", "related", "--run", "--passWithNoTests", *fe_files]
        try:
            rc |= subprocess.run(cmd, cwd=FRONTEND).returncode
        except FileNotFoundError:
            print(
                "npx not found: install node to run the frontend tests", file=sys.stderr
            )
            rc = 1
    if guards:
        rc |= subprocess.run(["bash", "scripts/checks/run-all.sh"], cwd=ROOT).returncode
    if not (py_tests or fe_files or guards):
        print("Nothing to run: no backend, frontend or guard file with tests changed.")
    return 1 if rc else 0


if __name__ == "__main__":
    os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
    sys.exit(main())
