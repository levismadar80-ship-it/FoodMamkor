"""
Module:   dark_surfaces
Purpose:  Find every dark background in the frontend's product code, so a new
          dark panel on the light site cannot land unnoticed (Sapir 04/12: the
          account sheet and the cookie banner were dark green on a light site).
Does NOT: decide whether a dark surface is right. The footer, the closing
          bands, a toast and a filled button are dark on purpose; they live in
          the baseline. It only answers "did a dark background enter that
          nobody wrote down". Wrapper: scripts/checks/dark-surface-ratchet.sh.
Blind spots (known, accepted): gradients (from-/via-/to-, e.g. the auth hero
          scrims), bg-[rgb(…)] / bg-[var(…)], classes built at runtime
          (`bg-${x}`), variant-only dark panels (md:bg-black), CSS files.
Related:  frontend/tailwind.tokens.json (the palette), docs/DESIGN.md §Color,
          scripts/checks/z-index-tokens.sh (the ratchet shape copied).
History:  MEH-4309 (creation).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

TOKENS = Path(__file__).resolve().parents[3] / "frontend" / "tailwind.tokens.json"


def _lum(h: str) -> float:
    h = h.lstrip("#")
    if len(h) in (3, 4):
        h = "".join(c * 2 for c in h[:3])
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    return 0.299 * r + 0.587 * g + 0.114 * b


def dark_token_names(tokens: Path = TOKENS) -> list[str]:
    """Every colour token whose value is dark, read from the palette itself, so
    an alias of a dark colour (state-selected = primary-dark) cannot slip by."""
    colors = json.loads(tokens.read_text(encoding="utf-8"))["theme"]["extend"]["colors"]
    names: list[str] = []
    for k, v in colors.items():
        items = v.items() if isinstance(v, dict) else [("", v)]
        for sub, val in items:
            name = k if sub in ("", "DEFAULT") else f"{k}-{sub}"
            if isinstance(val, str) and re.fullmatch(r"#[0-9a-fA-F]{3,8}", val) and _lum(val) < DARK_LUM:
                names.append(name)
    return names


# Near-black and deep green only (primary-dark ≈ 62, text ≈ 27). The gold
# accent (≈ 104), the CTA green (≈ 84) and the red of errors (≈ 79) are
# brand accents on chips and buttons, not page surfaces.
DARK_LUM = 75
# The site's own dark tokens (from the palette) and Tailwind's default dark
# shades. bg-primary (the CTA colour, ~135 uses, mostly buttons) is left out
# on purpose: a primary-coloured panel is the reviewer's call.
NOT_SURFACES = {"primary", "action-primary", "green-500"}
_TOKEN_ALT = "|".join(sorted((re.escape(n) for n in dark_token_names() if n not in NOT_SURFACES), key=len, reverse=True))
DARK_NAMED = (
    r"(?:" + _TOKEN_ALT + r"|text|black"
    r"|(?:gray|neutral|stone|zinc|slate)-(?:[6-9]00|950)"
    r"|(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:[89]00|950))"
)
# A variant prefix (hover:, focus:, md:, group-hover:, data-[…]: …) is part of
# the token and excluded: a hover tint is not a surface. Opacity under /60 is a
# scrim or a wash, not a surface.
CLASS_RE = re.compile(
    r"(?<![\w:/\[-])bg-(" + DARK_NAMED + r"|\[#[0-9a-fA-F]{3,8}\])(?:/(\d+|\[[\d.]+\]))?(?![\w-])"
)
COMMENT_RE = re.compile(r"^\s*(\*|//|/\*|\{/\*)")
SCAN_DIRS = ("frontend/app", "frontend/components")
SKIP_PARTS = ("/dev/", "__tests__", "/generated/")
EXTS = (".js", ".jsx", ".ts", ".tsx")
# Canvas renderers draw share images, not page surfaces.
SKIP_FILES = ("ReviewCardCanvas.jsx", "StoryCardCanvas.jsx")


def _hex_alpha_low(h: str) -> bool:
    h = h.lstrip("#")
    if len(h) == 4:
        return int(h[3] * 2, 16) < 153
    if len(h) == 8:
        return int(h[6:8], 16) < 153
    return False


def _opacity_low(op: str | None) -> bool:
    if not op:
        return False
    num = float(op.strip("[]"))
    # bracket values are fractions when ≤ 1 (/[0.9], /[1]); bare ones are percent
    num = num * 100 if op.startswith("[") and num <= 1 else num
    return num < 60


def scan_text(text: str) -> list[tuple[int, str]]:
    """(line, token) for every dark background class in one file's text."""
    hits: list[tuple[int, str]] = []
    for n, line in enumerate(text.splitlines(), 1):
        if COMMENT_RE.match(line):
            continue
        code = re.split(r"\s//\s|\{/\*", line, maxsplit=1)[0]  # trailing comment is prose
        for m in CLASS_RE.finditer(code):
            color, op = m.group(1), m.group(2)
            if color.startswith("[#") and (_lum(color[2:-1]) >= DARK_LUM or _hex_alpha_low(color[2:-1])):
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
