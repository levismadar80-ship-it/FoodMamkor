#!/usr/bin/env python3
"""
Module:   brand_colors
Purpose:  Keep the design tokens the same where they cannot be imported. The one
          source is docs/DESIGN.md, exported to frontend/tailwind.tokens.json;
          the site reads the tokens, and every email reads
          services/email_branding.py. A static page, a manifest or a script
          outside the site can only hold a copy, and so can a document that an
          agent reads before it designs: this script writes email_branding.py
          and those copies, and checks them.
Touches:  without --check, rewrites email_branding.py, the files in COPIES,
          BACKGROUND_COPIES and DOCS, and the test files that quote a changed
          colour.
Does NOT: change a token (docs/DESIGN.md does), the logo files (a drawn asset,
          changed only on Sapir's word), or read
          frontend/{app,components,lib,hooks}: scripts/checks/raw-color-tokens.sh
          stops a hand-written colour there.
Related:  scripts/checks/brand-colors-guard.sh (runs --check on every PR),
          tests/test_brand_colors.py, backend/app/services/email_branding.py.
History:  28/12/2026 (refs MEH-4467): Sapir asked to join the hand-written
          colours; about 110 in the emails became names.
          30/12/2026 (refs MEH-4467): the page background and the documents.
          The background had changed and only the green was checked: the status
          page kept the old cream, and four documents gave design agents old
          text and gold values.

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
OWNER = "backend/app/services/email_branding.py"

# Name in email_branding.py -> token. A name there with no row here has no token.
TOKEN_OF = {
    "BRAND": "primary",
    "BRAND_LIGHT": "green-50",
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
# Files that hold a copy of the page background, and where in the file it is.
# Emails are not here: their frame keeps its own cream (PAGE_BG, ADR-050).
BACKGROUND_COPIES = {
    "backend/app/services/mcp_apps_admin_view.html": r"--green:#\w{6};--cream:#(\w{6})",
    "backend/app/services/mcp_apps_view.html": r"--green:#\w{6};--cream:#(\w{6})",
    "extensions/add-to-mehamakor/options.html": r"body \{[^}]*background: #(\w{6})",
    "frontend/public/manifest-en.json": r'"background_color": "#(\w{6})"',
    "frontend/public/manifest.json": r'"background_color": "#(\w{6})"',
    "frontend/public/offline-en.html": r"body\{margin:0;background:#(\w{6})",
    "frontend/public/offline.html": r"body\{margin:0;background:#(\w{6})",
    "infra/cloudflare/uptime-probe/worker.js": r"color-scheme:light dark;--bg:#(\w{6})",
}
# Documents a person or an agent takes a colour from: a token's name followed by
# its value («muted #545048», «| `text` | `#1C1A17` |») must be the token's value.
# DESIGN.md is the source and also lists the dark theme, so it is not here.
DOCS = (
    ".claude/agents/design-review.md",
    ".claude/commands/design-review/design-principles.md",
    ".impeccable.md",
    "docs/BRAND.md",
    "docs/CONTEXT.md",
    "docs/DESIGN-SYSTEM-BRIEF.md",
    "docs/TESTING.md",
    "docs/templates/01-claude-design.md",
)
# Where a copy of the green or the background not listed above fails the check.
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


def palette(root: Path) -> dict[str, str]:
    """Token -> its six digits, lowercase, no «#»."""
    colors = json.loads(_read(root, TOKENS))["theme"]["extend"]["colors"]
    return {
        key: value.lower().lstrip("#")
        for key, value in colors.items()
        if isinstance(value, str)
    }


def tokens(root: Path) -> dict[str, str]:
    """Name in email_branding.py -> the value of its token."""
    colors = palette(root)
    return {name: colors[key] for name, key in TOKEN_OF.items()}


def _set_digits(match: re.Match[str], group: int, value: str) -> str:
    """The matched text with the digits in `group` replaced; a right value stays as typed."""
    if match[group].lower() == value:
        return match[0]
    start, end = (at - match.start() for at in match.span(group))
    return match[0][:start] + value.upper() + match[0][end:]


def with_tokens(root: Path, name: str, text: str) -> str:
    """The text of a background copy or a document, with every value its token's."""
    colors = palette(root)
    if pattern := BACKGROUND_COPIES.get(name):
        text = re.sub(pattern, lambda m: _set_digits(m, 1, colors["background"]), text)
    if name in DOCS:
        keys = "|".join(map(re.escape, sorted(colors, key=len, reverse=True)))
        named = (
            rf"(?i)(?<![\w#/.-])({keys})(?![\w-])[`*]*\s*[|:]?\s*`?#([0-9a-f]{{6}})\b"
        )
        text = re.sub(named, lambda m: _set_digits(m, 2, colors[m[1].lower()]), text)
    return text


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
    background = palette(root)["background"]
    out += [
        f"{name}: the page background is not where BACKGROUND_COPIES in "
        "scripts/brand_colors.py looks for it"
        for name, pattern in BACKGROUND_COPIES.items()
        if not re.search(pattern, _read(root, name))
    ]
    out += [
        f"{name}: holds an old value of a colour token"
        for name in (*BACKGROUND_COPIES, *DOCS)
        if with_tokens(root, name, before := _read(root, name)) != before
    ]
    out += [
        f"{name}: a new copy of the page background; add the file to "
        "BACKGROUND_COPIES in scripts/brand_colors.py"
        for name in files_with(root, [background], *WATCHED)
        if name not in BACKGROUND_COPIES and not LOGOS.match(name)
    ]
    for path in sorted((root / "backend/app").rglob("*.py")):
        name = path.relative_to(root).as_posix()
        if name == OWNER:
            continue
        out += [
            f"{name}:{line}: {color} is written by hand; import its name from "
            "app.services.email_branding"
            for line, color in colors_in_python(path.read_text(encoding="utf-8"))
        ]
    return out


def write(root: Path) -> list[str]:
    """Give every copy its token's value; returns the files changed."""
    changed = []
    for name in dict.fromkeys((*BACKGROUND_COPIES, *DOCS)):
        before = _read(root, name)
        after = with_tokens(root, name, before)
        if after != before:
            (root / name).write_bytes(after.encode("utf-8"))
            changed.append(name)
    want, have = tokens(root), owned(root)
    new_of = {have[name]: value for name, value in want.items() if have[name] != value}
    if not new_of:
        return changed
    old = re.compile("|".join(new_of), re.I)
    tests = [
        name
        for name in files_with(root, list(new_of), ".")
        if TESTS.search(name) and not LOGOS.match(name)
    ]
    for name in dict.fromkeys((OWNER, *COPIES, *tests)):
        before = _read(root, name)
        after = old.sub(lambda match: new_of[match.group().lower()], before)
        if after != before:
            (root / name).write_bytes(after.encode("utf-8"))
            changed.append(name)
    return list(dict.fromkeys(changed))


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
