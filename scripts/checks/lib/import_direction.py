"""
Module:   import_direction
Purpose:  Read every import in the backend and the frontend, and report the ones
          that point the wrong way: a shared layer that imports the screen or
          the route using it. Compares them with a frozen list.
Touches:  nothing. Reads tracked files, prints; `--write` rewrites the list.
Does NOT: say where the code should go (code-change.md rule 45 and the reviewer
          do), look at copies (clone_ratchet.py) or names (duplicate_names.py).
Related:  scripts/checks/import-direction.sh (the guard),
          scripts/checks/import-direction-baseline.txt (what exists today).
History:  MEH-4467 (creation).

Industry form: Import Linter «layers» (Python) and dependency-cruiser
«forbidden» (JavaScript). Same idea in one file for both languages, with no new
dependency, like clone_ratchet.py beside jscpd.
"""
from __future__ import annotations

import ast
import re
import subprocess
import sys
import tempfile
from pathlib import Path

BASELINE = "scripts/checks/import-direction-baseline.txt"

# (files the rule covers, what they must not import, what to do instead).
# components/icons/ and app/fonts/ hold drawings and font files, open to all.
RULES: list[tuple[str, str, str]] = [
    (r"backend/app/(services|models|schemas|utils)/", r"backend/app/routers(/|$)",
     "a route file uses the services, not the other way round: move the shared part to app/services"),
    (r"backend/app/(models|utils)/", r"backend/app/services(/|$)",
     "models and utils know nothing about the services: move the part down, or the caller up"),
    (r"backend/app/routers/", r"backend/app/routers/.",
     "two routes share it, so it belongs in app/services"),
    (r"frontend/components/ui/", r"frontend/(components/(?!ui/|icons/)|app/(?!fonts/))",
     "a ui/ part knows no feature: pass it in as a prop, or move the shared part to ui/ or lib/"),
    (r"frontend/lib/", r"frontend/(components/(?!icons/)|app/(?!fonts/))",
     "lib/ holds what screens share, so it does not import a screen or a component"),
    (r"frontend/components/", r"frontend/app/(?!fonts/)",
     "a component is used by pages, so it does not import from one: move the shared part to components/ or lib/"),
]
JS_IMPORT = re.compile(
    r"""(?:^|[;\n}])\s*(?:import|export)\b[^'";]*?\bfrom\s*["']([^"']+)["']"""
    r"""|(?:^|[;\n])\s*import\s*["']([^"']+)["']"""
    r"""|\bimport\(\s*(?:/\*.*?\*/\s*)?["']([^"']+)["']\s*\)""", re.S)
JS_COMMENT = re.compile(r"/\*.*?\*/|(?m:^[ \t]*//[^\n]*$)", re.S)
SKIP = re.compile(r"(^|/)(__tests__|tests?|e2e)/|\.test\.|\.spec\.|^frontend/lib/generated/")


def tracked(root: Path) -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z", "backend/app", "frontend/app", "frontend/components", "frontend/lib"],
                         cwd=root, capture_output=True, text=True, check=True).stdout
    return [f for f in out.split("\0") if re.search(r"\.(py|jsx?|tsx?|mjs)$", f) and not SKIP.search(f)]


def python_targets(path: str, text: str, known: set[str]) -> list[tuple[int, str]]:
    package = path[len("backend/"):].split("/")[:-1]
    found = []
    for node in ast.walk(ast.parse(text)):
        if isinstance(node, ast.Import):
            found += [(node.lineno, a.name.split(".")) for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            base = package[: len(package) - node.level + 1] if node.level else []
            module = [*base, *(node.module or "").split(".")] if node.module else base
            for a in node.names:
                # `from app.routers import orders` names a file; `from app.models import User` does not.
                child = "backend/" + "/".join([*module, a.name])
                is_file = f"{child}.py" in known or f"{child}/__init__.py" in known
                found.append((node.lineno, [*module, a.name] if is_file else module))
    return [(line, "backend/" + "/".join(parts)) for line, parts in found if parts[:1] == ["app"]]


def js_targets(path: str, text: str) -> list[tuple[int, str]]:
    # Comments go, line numbers stay.
    text = JS_COMMENT.sub(lambda m: "\n" * m.group().count("\n"), text)
    found = []
    for m in JS_IMPORT.finditer(text):
        spec = next(g for g in m.groups() if g)
        line = text.count("\n", 0, m.start(m.lastindex or 0)) + 1
        if spec.startswith("@/"):
            found.append((line, "frontend/" + spec[2:]))
        elif spec.startswith("."):
            parts = path.split("/")[:-1]
            for step in spec.split("/"):
                if step == "..":
                    parts = parts[:-1]
                elif step != ".":
                    parts.append(step)
            found.append((line, "/".join(parts)))
    return found


def targets(root: Path, f: str, known: set[str]) -> list[tuple[int, str]]:
    text = (root / f).read_text(encoding="utf-8") if (root / f).is_file() else ""
    return python_targets(f, text, known) if f.endswith(".py") else js_targets(f, text)


def wrong_way(root: Path, files: list[str]) -> dict[str, tuple[int, str]]:
    """{"file -> target": (line, what to do)} for every import that points up."""
    known, found = set(files), {}
    for f in files:
        rules = [r for r in RULES if re.match(r[0], f)]
        if not rules:
            continue
        for line, target in targets(root, f, known):
            for _, forbidden, advice in rules:
                if re.match(forbidden, target):
                    found.setdefault(f"{f} -> {target}", (line, advice))
                    break
    return found


def read_baseline(root: Path) -> set[str]:
    p = root / BASELINE
    lines = p.read_text(encoding="utf-8").splitlines() if p.is_file() else []
    return {x for x in lines if x and not x.startswith("#")}


def self_test() -> int:
    cases = {
        "backend/app/services/a.py": ("def f():\n    from app.routers.orders import total\n", 1),
        "backend/app/services/b.py": ("from ..routers import orders\n", 1),
        "backend/app/services/c.py": ("from app.models import User\nX = 'app.routers.orders'\n", 0),
        "backend/app/models/d.py": ("import app.services.fees\n", 1),
        "backend/app/routers/orders.py": ("from app.services import fees\n", 0),
        "backend/app/routers/e.py": ("from app.routers.orders import router\n", 1),
        "backend/app/services/fees.py": ("", 0),
        "frontend/components/ui/A.jsx": ('// a comment first\nimport {\n  B,\n} from "@/components/cart/B";\n', 1),
        "frontend/components/ui/C.jsx": ('import B from "./B";\nimport x from "@/lib/x";\n// import Z from "@/app/z";\n', 0),
        "frontend/lib/x.js": ('const M = () => import("../components/Map");\n', 1),
        "frontend/components/D.jsx": ('export { p } from "@/app/[locale]/page";\n', 1),
    }
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        for name, (text, _) in cases.items():
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_text(text, encoding="utf-8")
        found = wrong_way(root, list(cases))
    bad = [n for n, (_, want) in cases.items() if sum(k.startswith(n + " ") for k in found) != want]
    for n in bad:
        print(f"self-test: {n} read wrong; found {[k for k in found if k.startswith(n)]}")
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    root = Path.cwd()
    files = tracked(root)
    found = wrong_way(root, files)
    # Both languages must be read, or an empty answer would look like a clean one.
    for part in ("backend/", "frontend/"):
        if sum(f.startswith(part) for f in files) < 200 or not any(
            t for f in files if f.startswith(part) for t in targets(root, f, set(files))
        ):
            print(f"import-direction: no imports read under {part}, so nothing was checked.")
            return 1
    if "--write" in argv:
        head = ("# Imports that pointed the wrong way when the check was added (import-direction.sh).\n"
                "# The list only shrinks: python3 scripts/checks/lib/import_direction.py --write\n")
        (root / BASELINE).write_text(head + "".join(f"{k}\n" for k in sorted(found)), encoding="utf-8")
        print(f"import-direction: wrote {len(found)} lines.")
        return 0
    old = read_baseline(root)
    new, gone = sorted(set(found) - old), sorted(old - set(found))
    for key in new:
        line, advice = found[key]
        name, target = key.split(" -> ")
        print(f"{name}:{line}: imports {target}: {advice}")
        print(f"::warning file={name},line={line}::import-direction: imports {target}: {advice}")
    if new:
        print(f"import-direction: WARNING {len(new)} new import(s) point the wrong way (does not fail the PR).")
    if gone:
        print(f"import-direction: {len(gone)} line(s) in {BASELINE} are fixed or gone; run "
              "python3 scripts/checks/lib/import_direction.py --write to drop them:")
        for key in gone:
            print(f"  STALE {key}")
    print(f"import-direction: {len(files)} files read, {len(old) - len(gone)} known, {len(new)} new.")
    # A new import only warns; a line that allows an import nobody makes fails (MEH-4467).
    return 1 if gone else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
