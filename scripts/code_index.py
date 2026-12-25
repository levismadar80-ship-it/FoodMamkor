"""Module:   scripts/code_index.py
Purpose:  The code index: one row per code module (path + the first line of its
          header comment), computed from the code every time it is asked for.
Touches:  reads backend/app, frontend/{lib,hooks,components,app}. Writes nothing.
Does NOT: keep a copy in git. docs/CODE_INDEX.md used to hold the table, and
          543 of 4,469 staging commits in 30 days rewrote it, each a merge
          conflict waiting to happen (MEH-4440, Sapir 08/12). A list made from
          the code on demand can never be stale and never conflicts.
Related:  docs/CODE_INDEX.md (how to search), tests/test_meh3604_code_index.py
          (every module has a header; the no-header baseline only shrinks).
History:  MEH-3604 (generated table in the doc); MEH-4440 (computed, not kept).

Usage:
  python3 scripts/code_index.py date תאריך   # rows whose path or summary has any word
  python3 scripts/code_index.py              # the whole index, as markdown tables
"""

from __future__ import annotations

import ast
import os
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
NO_HEADER = "— אין כותרת —"
MAX = 160

# (root, label) — order is the order of the sections in the doc.
ROOTS = [
    ("backend/app", "שרת — `backend/app`"),
    ("frontend/lib", "אתר — `frontend/lib`"),
    ("frontend/hooks", "אתר — `frontend/hooks`"),
    ("frontend/components", "אתר — `frontend/components`"),
    ("frontend/app", "אתר — קבצים שאינם route תחת `frontend/app`"),
]
JS_EXT = {".js", ".jsx", ".ts", ".tsx", ".mjs"}
# Next.js route files: FEATURES.md «route inventory» owns them, not this index.
ROUTE_FILE = re.compile(
    r"^(page|layout|loading|error|not-found|route|template|default|global-error|"
    r"opengraph-image|twitter-image|sitemap|robots|manifest|icon|apple-icon)\.(js|jsx|ts|tsx)$"
)
SKIP_DIRS = {"generated", "__tests__", "__pycache__", "node_modules"}
# Tool pragmas are not a header: skipped, so a file whose only top comment is
# one of these counts as headerless (reviewer finding, MEH-3604).
JS_PRAGMA = re.compile(
    r"^\s*(['\"]use (client|server)['\"];?|//\s*@ts-(check|nocheck)|"
    r"//\s*(eslint|prettier|istanbul|c8|vitest)\b.*|/\*\s*(eslint|prettier|istanbul|c8)\b.*\*/)\s*$"
)



def _clean(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip().replace("|", "\\|").replace("`", "'")
    if len(text) <= MAX:
        return text
    cut = text[: MAX - 1]
    stop = max(cut.rfind(". "), cut.rfind("; "))
    cut = cut[: stop + 1] if stop > MAX // 2 else cut[: cut.rfind(" ")]
    return cut.rstrip() + " …"


def _summary(lines: list[str]) -> str:
    """«Purpose:» field (with its continuation lines) if present, else the first paragraph."""
    lines = [l.rstrip() for l in lines]
    for i, line in enumerate(lines):
        m = re.match(r"^\s*Purpose:\s*(.*)$", line)
        if m:
            parts = [m.group(1)]
            for nxt in lines[i + 1 :]:
                if not nxt.strip() or re.match(r"^\s*[A-Z][A-Za-z ]{1,12}:\s", nxt):
                    break
                parts.append(nxt.strip())
            return _clean(" ".join(parts))
    para: list[str] = []
    for line in lines:
        s = line.strip()
        if not s or re.match(r"^(Module|File):", s):
            if para:
                break
            continue
        para.append(s)
    return _clean(" ".join(para)) if para else ""


def _py_header(path: Path) -> str:
    try:
        doc = ast.get_docstring(ast.parse(path.read_text(encoding="utf-8")))
    except SyntaxError:
        doc = None
    if doc:
        return _summary(doc.splitlines())
    comments = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("#!") or "coding" in line[:25] and line.startswith("#"):
            continue
        if line.startswith("#"):
            comments.append(line.lstrip("#"))
        elif line.strip():
            break
        elif comments:
            break
    return _summary(comments)


def _js_header(path: Path) -> str:
    lines = path.read_text(encoding="utf-8").splitlines()
    i = 0
    while i < len(lines) and (not lines[i].strip() or JS_PRAGMA.match(lines[i])):
        i += 1
    if i >= len(lines):
        return ""
    first = lines[i].strip()
    body: list[str] = []
    if first.startswith("/*"):
        for line in lines[i:]:
            s = line.strip()
            end = "*/" in s
            s = re.sub(r"^/\*\*?|\*/$", "", s).strip()
            s = re.sub(r"^\*\s?", "", s)
            body.append(s)
            if end:
                break
    elif first.startswith("//"):
        for line in lines[i:]:
            if not line.strip().startswith("//"):
                break
            body.append(line.strip()[2:].lstrip("/ "))
    return _summary(body)



def collect() -> dict[str, list[tuple[str, str]]]:
    out: dict[str, list[tuple[str, str]]] = {}
    for root, _label in ROOTS:
        rows = []
        for dirpath, dirnames, filenames in os.walk(REPO / root):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
            for name in sorted(filenames):
                p = Path(dirpath) / name
                rel = p.relative_to(REPO).as_posix()
                if root == "backend/app":
                    if p.suffix != ".py":
                        continue
                    if name == "__init__.py" and not p.read_text(encoding="utf-8").strip():
                        continue
                    rows.append((rel, _py_header(p)))
                else:
                    if p.suffix not in JS_EXT or ".test." in name or ".spec." in name:
                        continue
                    if root == "frontend/app" and ROUTE_FILE.match(name):
                        continue
                    rows.append((rel, _js_header(p)))
        out[root] = sorted(rows)
    return out


def render(data: dict[str, list[tuple[str, str]]]) -> str:
    # No counts in the block: every PR that adds a file would rewrite the same
    # line, and parallel PRs would conflict on it. Sorted rows merge cleanly.
    parts = []
    for root, label in ROOTS:
        parts += [f"### {label}", "", "| קובץ | מה הוא עושה (מהכותרת) |", "|---|---|"]
        prefix = root + "/"
        for rel, summ in data[root]:
            parts.append(f"| `{rel[len(prefix):]}` | {summ or NO_HEADER} |")
        parts.append("")
    return "\n".join(parts)



def search(words: list[str]) -> list[str]:
    """Rows whose path or summary contains any of the words, case ignored."""
    needles = [w.lower() for w in words if w.strip()]
    out = []
    for rows in collect().values():
        for rel, summ in rows:
            hay = f"{rel} {summ}".lower()
            if any(n in hay for n in needles):
                out.append(f"{rel} — {summ or NO_HEADER}")
    return out


def main(argv: list[str]) -> int:
    if not argv:
        print(render(collect()))
        return 0
    rows = search(argv)
    print("\n".join(rows) if rows else "(no module matches: " + " ".join(argv) + ")")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
