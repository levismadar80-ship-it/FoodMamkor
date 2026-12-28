#!/usr/bin/env python3
"""
Module:   brand_colors
Purpose:  Keep the design tokens the same where they cannot be imported. The one
          source is docs/DESIGN.md, exported to frontend/tailwind.tokens.json;
          the site reads the tokens, and every email reads
          services/email_colors.py. A static page, a manifest or a script
          outside the site can only hold a copy: this script writes
          email_colors.py and those copies, and checks them.
Touches:  without --check, rewrites email_colors.py, the files in COPIES and
          the test files that quote a changed colour.
Does NOT: change a token (docs/DESIGN.md does), the logo files (a drawn asset,
          changed only on Sapir's word), or read
          frontend/{app,components,lib,hooks}: scripts/checks/raw-color-tokens.sh
          stops a hand-written colour there.
Related:  scripts/checks/brand-colors-guard.sh (runs --check on every PR),
          tests/test_brand_colors.py, backend/app/services/email_colors.py.
History:  28/12/2026 (refs MEH-4467): Sapir asked to join the hand-written
          colours; about 110 in the emails became names.

Usage: python3 scripts/brand_colors.py          # after a token changed
       python3 scripts/brand_colors.py --check  # exit 1 on a stale or new copy
"""

from __future__ import annotations

import ast
import json
import re
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOKENS = "frontend/tailwind.tokens.json"
OWNER = "backend/app/services/email_colors.py"

# Name in email_colors.py -> token. A name there with no row here has no token.
TOKEN_OF = {
    "BRAND": "primary",
    "BRAND_LIGHT": "green-50",
    "PAGE_BG": "background",
    "SURFACE": "surface",
    "TEXT": "text",
    "MUTED": "fg-muted",
    "SMALL_PRINT": "muted",
    "CARD_BORDER": "border",
}

# Files that cannot import a value, so they hold a copy of the brand green.
COPIES = (
    "backend/app/services/mcp_apps_admin_view.html",
    "backend/app/services/mcp_apps_view.html",
    "extensions/add-to-mehamakor/content.js",
    "extensions/add-to-mehamakor/options.html",
    "frontend/app/globals.css",
    "frontend/public/manifest-en.json",
    "frontend/public/manifest.json",
    "frontend/public/offline-en.html",
    "frontend/public/offline.html",
    "infra/apps-script/outreach-queue.gs",
    "infra/cloudflare/uptime-probe/worker.js",
)
# Where a copy of the green that is not listed above fails the check.
WATCHED = ("extensions", "frontend/public", "infra")
# Drawn logos, and the test that quotes their colours.
LOGOS = re.compile(
    r"^frontend/(public/(favicon|logo[\w-]*|site-badge)\.svg|__tests__/BrandIcons\.test\.js)$"
)
TESTS = re.compile(r"(^tests/|/__tests__/|\.test\.|\.spec\.)")
# «#1c1a17» anywhere in a string; «#666» only as a whole string or a CSS value,
# because «#305» inside a sentence is a number.
COLOR = re.compile(r"#[0-9a-fA-F]{6}\b|(?:^|:\s*|solid )#[0-9a-fA-F]{3}(?=$|[;\"' ])")


def _read(root: Path, name: str) -> str:
    return (root / name).read_bytes().decode("utf-8")


def tokens(root: Path) -> dict[str, str]:
    """Name in email_colors.py -> the token's six digits, lowercase, no «#»."""
    colors = json.loads(_read(root, TOKENS))["theme"]["extend"]["colors"]
    return {
        name: str(colors[key]).lower().lstrip("#") for name, key in TOKEN_OF.items()
    }


def owned(root: Path) -> dict[str, str]:
    found = re.findall(r'^([A-Z_]+) = "#([0-9a-fA-F]{6})"$', _read(root, OWNER), re.M)
    values = {name: value.lower() for name, value in found}
    missing = TOKEN_OF.keys() - values.keys()
    if missing:
        raise SystemExit(f'{OWNER}: no line NAME = "#rrggbb" for {sorted(missing)}')
    return values


def files_with(root: Path, values: list[str], *paths: str) -> list[str]:
    """Tracked files under `paths` that hold one of the colours, in any case."""
    patterns = [part for value in values for part in ("-e", value)]
    done = subprocess.run(
        ["git", "grep", "-liIF", *patterns, "--", *paths],
        cwd=root,
        capture_output=True,
        text=True,
    )
    if done.returncode > 1:
        raise SystemExit(done.stderr)
    return done.stdout.splitlines()


def colors_in_python(source: str) -> Iterator[tuple[int, str]]:
    """Each hex colour inside a string, with its line. Docstrings and comments are prose."""
    tree = ast.parse(source)
    prose = {
        id(node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
    }
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Constant)
            and isinstance(node.value, str)
            and id(node) not in prose
        ):
            for match in COLOR.finditer(node.value):
                line = node.lineno + node.value.count("\n", 0, match.start())
                yield line, "#" + match.group().rpartition("#")[2]


def problems(root: Path) -> list[str]:
    want, have = tokens(root), owned(root)
    out = [
        f"{OWNER}: {name} is #{have[name]}, the token {TOKEN_OF[name]} is #{value}"
        for name, value in want.items()
        if have[name] != value
    ]
    green = want["BRAND"]
    out += [
        f"{name}: does not hold the brand green #{green}"
        for name in COPIES
        if green not in _read(root, name).lower()
    ]
    out += [
        f"{name}: a new copy of the brand green; read the token, or add the file to "
        "COPIES in scripts/brand_colors.py"
        for name in files_with(root, [green], *WATCHED)
        if name not in COPIES and not LOGOS.match(name)
    ]
    for path in sorted((root / "backend/app").rglob("*.py")):
        name = path.relative_to(root).as_posix()
        if name == OWNER:
            continue
        out += [
            f"{name}:{line}: {color} is written by hand; import its name from "
            "app.services.email_colors"
            for line, color in colors_in_python(path.read_text(encoding="utf-8"))
        ]
    return out


def write(root: Path) -> list[str]:
    """Replace each colour email_colors.py still holds with its token."""
    want, have = tokens(root), owned(root)
    new_of = {have[name]: value for name, value in want.items() if have[name] != value}
    if not new_of:
        return []
    old = re.compile("|".join(new_of), re.I)
    tests = [
        name
        for name in files_with(root, list(new_of), ".")
        if TESTS.search(name) and not LOGOS.match(name)
    ]
    changed = []
    for name in dict.fromkeys((OWNER, *COPIES, *tests)):
        before = _read(root, name)
        after = old.sub(lambda match: new_of[match.group().lower()], before)
        if after != before:
            (root / name).write_bytes(after.encode("utf-8"))
            changed.append(name)
    return changed


def main(argv: list[str]) -> int:
    if argv not in ([], ["--check"]):
        print(__doc__)
        return 2
    if not argv:
        for name in write(ROOT):
            print(f"updated {name}")
    found = problems(ROOT)
    for line in found:
        print(line)
    if found and argv:
        print("After a token change, run: python3 scripts/brand_colors.py")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
