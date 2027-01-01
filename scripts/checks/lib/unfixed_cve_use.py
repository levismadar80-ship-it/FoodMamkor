#!/usr/bin/env python3
"""Module:   unfixed_cve_use.py
Purpose:  Fail when server code uses a library part that has a known
          vulnerability with no fixed release yet. While pip-audit is told to
          let such a CVE through, this is what keeps the claim «nothing here
          uses it» true.
Touches:  nothing; reads the tracked backend/**/*.py files.
Does NOT: run pip-audit, or know about a CVE that is not in UNFIXED below. A
          use through getattr() or importlib with a string built at run time
          is not seen.
Related:  scripts/checks/unfixed-cve-guard.sh, the pip-audit step of the CI
          gate workflow (its dated exception), docs/SECURITY.md.
History:  MEH-4467 (creation, 31/12/2026: CVE-2026-137940, Pillow ImageMath,
          no fixed Pillow on PyPI; the newest is 13.0.0).

Usage:  unfixed_cve_use.py [--self-test]
"""

from __future__ import annotations

import ast
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
# Module path -> the CVE that has no fixed release. When a fixed release is out
# and installed, the row and pip-audit's exception go together.
UNFIXED = {"PIL.ImageMath": "CVE-2026-137940 (Pillow ImageMath divide crash)"}


def uses(source: str) -> list[tuple[int, str]]:
    """Each line that imports or reaches one of the UNFIXED modules."""
    tree = ast.parse(source)
    found: list[tuple[int, str]] = []
    for node in ast.walk(tree):
        names: list[str] = []
        if isinstance(node, ast.Import):
            names = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            names = [node.module] + [f"{node.module}.{a.name}" for a in node.names]
        elif isinstance(node, ast.Attribute):
            names = [_dotted(node)]
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            names = [node.value]  # importlib.import_module("PIL.ImageMath")
        for name in names:
            for mod in UNFIXED:
                if name == mod or name.startswith(mod + "."):
                    found.append((node.lineno, mod))
    return sorted(set(found))


def _dotted(node: ast.AST) -> str:
    parts: list[str] = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if isinstance(node, ast.Name):
        parts.append(node.id)
    return ".".join(reversed(parts))


def scan(root: Path) -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "backend"],
        cwd=root, capture_output=True, text=True, check=True,
    ).stdout
    problems = []
    files = [f for f in out.split("\0") if f.endswith(".py") and (root / f).is_file()]
    for f in files:
        try:
            found = uses((root / f).read_text(encoding="utf-8"))
        except SyntaxError as e:
            problems.append(f"{f}:{e.lineno or 1}: could not be read, so it was not checked: {e.msg}")
            continue
        problems += [f"{f}:{line}: uses {mod}, which has {UNFIXED[mod]} and no fixed release" for line, mod in found]
    if not files:
        problems.append("backend:1: no Python file was found, so nothing was checked")
    return problems


def self_test() -> int:
    cases = {
        "from PIL import ImageMath": 1,
        "import PIL.ImageMath": 1,
        "import PIL.ImageMath as im": 1,
        "from PIL.ImageMath import lambda_eval": 1,
        "import PIL\nPIL.ImageMath.lambda_eval({}, None)": 1,
        "import importlib\nimportlib.import_module('PIL.ImageMath')": 1,
        "from PIL import Image, ImageOps": 0,
        "from PIL import ImageMathematics": 0,
        "x = 'ImageMath is not used'": 0,
        "from .PIL import ImageMath": 0,  # a local package of that name
    }
    bad = [src for src, want in cases.items() if bool(uses(src)) != bool(want)]
    with tempfile.TemporaryDirectory() as d:  # the scan itself, red and green
        root = Path(d)
        subprocess.run(["git", "init", "-q"], cwd=root, check=True)
        (root / "backend/app").mkdir(parents=True)
        (root / "backend/app/ok.py").write_text("from PIL import Image\n")
        if scan(root):
            bad.append("a clean tree is red")
        (root / "backend/app/bad.py").write_text("x = 1\nfrom PIL import ImageMath\n")
        want = f"backend/app/bad.py:2: uses PIL.ImageMath, which has {UNFIXED['PIL.ImageMath']} and no fixed release"
        if scan(root) != [want]:
            bad.append("a use in an untracked new file is not found, or its line is wrong")
    for b in bad:
        print(f"self-test FAIL: {b!r}")
    print(f"unfixed_cve_use self-test: {'ok' if not bad else 'FAILED'} ({len(cases)} cases + a scan)")
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    problems = scan(ROOT)
    print("\n".join(problems) if problems else f"unfixed-cve: no server code uses {', '.join(UNFIXED)}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
