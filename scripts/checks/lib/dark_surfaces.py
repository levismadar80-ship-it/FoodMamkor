"""
Module:   dark_surfaces
Purpose:  Find every dark background in the frontend's product code, so a new
          dark panel on the light site cannot land unnoticed (Sapir 04/12: the
          account sheet and the cookie banner were dark green on a light site).
Does NOT: decide whether a dark surface is right. The footer, the closing
          bands, a toast and a filled button are dark on purpose; they live in
          the baseline. It only answers "did a dark background enter that
          nobody wrote down". Wrapper: scripts/checks/dark-surface-ratchet.sh.
Related:  frontend/tailwind.tokens.json (the palette), docs/DESIGN.md §Color,
          scripts/checks/z-index-tokens.sh (the ratchet shape copied).
History:  MEH-4309 (creation).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

# Dark background classes. A variant prefix (hover:, focus:, md:, group-hover:,
# data-[…]: …) is part of the token and excluded: a hover tint is not a surface.
# Opacity under /60 is a scrim or a wash, not a surface.
DARK_NAMED = r"(?:green-(?:700|800|900)|primary-dark|text|black|(?:gray|neutral|stone|zinc|slate)-(?:[6-9]00|950))"
CLASS_RE = re.compile(
    r"(?<![\w:/\[-])bg-(" + DARK_NAMED + r"|\[#[0-9a-fA-F]{3,8}\])(?:/(\d+|\[[\d.]+\]))?(?![\w-])"
)
COMMENT_RE = re.compile(r"^\s*(\*|//|/\*|\{/\*)")
SCAN_DIRS = ("frontend/app", "frontend/components")
SKIP_PARTS = ("/dev/", "__tests__", "/generated/")
EXTS = (".js", ".jsx", ".ts", ".tsx")
# Canvas renderers draw share images, not page surfaces.
SKIP_FILES = ("ReviewCardCanvas.jsx", "StoryCardCanvas.jsx")


def _hex_is_dark(h: str) -> bool:
    h = h.lstrip("#")
    if len(h) in (3, 4):
        h = "".join(c * 2 for c in h[:3])
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    return 0.299 * r + 0.587 * g + 0.114 * b < 110


def _opacity_low(op: str | None) -> bool:
    if not op:
        return False
    num = float(op.strip("[]"))
    num = num * 100 if num <= 1 and "." in op else num
    return num < 60


def scan_text(text: str) -> list[tuple[int, str]]:
    """(line, token) for every dark background class in one file's text."""
    hits: list[tuple[int, str]] = []
    for n, line in enumerate(text.splitlines(), 1):
        if COMMENT_RE.match(line):
            continue
        for m in CLASS_RE.finditer(line):
            color, op = m.group(1), m.group(2)
            if color.startswith("[#") and not _hex_is_dark(color[2:-1]):
                continue
            if _opacity_low(op):
                continue
            hits.append((n, m.group(0)))
    return hits


def scan_repo(root: Path) -> list[tuple[str, int, str]]:
    out: list[tuple[str, int, str]] = []
    for d in SCAN_DIRS:
        for p in sorted((root / d).rglob("*")):
            rel = p.relative_to(root).as_posix()
            if p.suffix not in EXTS or any(s in "/" + rel for s in SKIP_PARTS) or p.name in SKIP_FILES:
                continue
            for n, tok in scan_text(p.read_text(encoding="utf-8")):
                out.append((rel, n, tok))
    return out


if __name__ == "__main__":
    for rel, n, tok in scan_repo(Path(sys.argv[1] if len(sys.argv) > 1 else ".")):
        print(f"{rel}:{n}:{tok}")
