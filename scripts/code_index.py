"""Module:   scripts/code_index.py
Purpose:  The code index: one row per code module, browser check, test and
          script (path + the first line of its header comment), computed from
          the code every time it is asked for.
Touches:  reads backend/app, frontend/{lib,hooks,components,app} (code), and
          frontend/e2e, scripts, frontend/scripts, tests, frontend/__tests__
          (checks). Writes nothing.
Does NOT: keep a copy in git. docs/CODE_INDEX.md used to hold the table, and
          543 of 4,469 staging commits in 30 days rewrote it, each a merge
          conflict waiting to happen (MEH-4440, Sapir 08/12). A list made from
          the code on demand can never be stale and never conflicts.
Related:  docs/CODE_INDEX.md (how to search), tests/test_meh3604_code_index.py
          (every module has a header; the no-header baseline only shrinks).
History:  MEH-3604 (generated table in the doc); MEH-4440 (computed, not kept);
          MEH-4467 (checks and scripts too: 0 of 180 browser checks were listed,
          so a new check was written next to one that already did the job).

Usage:
  python3 scripts/code_index.py date תאריך   # rows whose path or summary has any word
  python3 scripts/code_index.py              # the whole index, as markdown tables
A search prints the code first, then browser checks and scripts, then tests, the
rows that match most of the words on top; at most SHOWN rows a group.
"""

from __future__ import annotations

import ast
import os
import re
import sys
import warnings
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
# What checks the code, and the scripts. Searched and printed like the code, but a
# file here needs no header: a test without one is described by its test titles.
CHECK_ROOTS = [
    ("frontend/e2e", "בדיקות דפדפן — `frontend/e2e`"),
    ("scripts", "סקריפטים ושומרים — `scripts`"),
    ("frontend/scripts", "סקריפטים — `frontend/scripts`"),
    ("backend/scripts", "סקריפטים של השרת — `backend/scripts`"),
    (".claude/hooks", "חסימות בזמן עבודה — `.claude/hooks`"),
    (".claude/scripts", "סקריפטים לעבודה — `.claude/scripts`"),
    (".github/scripts", "סקריפטים של CI — `.github/scripts`"),
    ("frontend/eslint-rules", "כללי lint — `frontend/eslint-rules`"),
    ("infra", "שירותים מחוץ לאתר — `infra`"),
    ("extensions", "תוספים לדפדפן — `extensions`"),
    ("tests", "טסטים של השרת — `tests`"),
    ("frontend/__tests__", "טסטים של האתר — `frontend/__tests__`"),
]
TEST_ROOTS = {"tests", "frontend/__tests__"}
# Code folders no list above covers, each with the reason. A new folder of code
# must join a list or this one (test_every_code_folder_is_in_the_index).
NOT_INDEXED: dict[str, str] = {
    ".agents": "outside skills, pinned copies",
    ".claude": "loose files at the top; its hooks and scripts are listed",
    ".design-sync": "previews made by the design tool",
    ".railway": "deploy settings",
    "backend": "entry files; app and scripts are listed",
    "backend/alembic": "migrations, one-time by nature (docs/MIGRATIONS.md)",
    "docs": "saved evidence",
    "frontend": "config files at the top",
    "frontend/.ds-sync-css": "made by the design tool",
    "frontend/.storybook": "Storybook set-up",
    "frontend/data": "data, not behaviour",
    "frontend/i18n": "next-intl set-up",
    "frontend/public": "files served as they are",
    "frontend/qa-artifacts": "one-time evidence",
    "frontend/stories": "examples of components/ui, which is listed",
    "frontend/types": "type declarations",
    "qa-artifacts": "one-time evidence",
}
SHOWN = 40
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
    lines = [line.rstrip() for line in lines]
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
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", SyntaxWarning)  # another file's «\\s», not ours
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



def _titles(text: str) -> str:
    """The first test titles of a file, for a test that has no header."""
    found = re.findall(r"""\b(?:test|it|describe)(?:\.\w+)?\(\s*(["'`])(.+?)\1\s*,""", text)
    names = [t for _q, t in found[:3]] or [
        n.replace("_", " ") for n in re.findall(r"^\s*def test_(\w+)", text, re.M)[:3]
    ]
    return _clean("; ".join(names))


def _check_summary(path: Path) -> str:
    if path.suffix == ".py":
        return _py_header(path) or _titles(path.read_text(encoding="utf-8"))
    text = path.read_text(encoding="utf-8")
    if path.suffix == ".sh":
        lines = text.splitlines()
        body = []
        for line in lines[1:] if lines and lines[0].startswith("#!") else lines:
            if line.startswith("#"):
                body.append(re.sub(r"^#\s?", "", line))
            elif line.strip() or any(b.strip() for b in body):
                break
        return _summary(body)
    header = _js_header(path)
    if not header:
        # Many specs put the header under the imports.
        block = re.search(r"^/\*\*?(.*?)\*/", text, re.S | re.M)
        if block and text[: block.start()].count("\n") < 40:
            header = _summary([re.sub(r"^\s*\*\s?", "", line) for line in block.group(1).splitlines()])
    return header or _titles(text)


def collect_checks() -> dict[str, list[tuple[str, str]]]:
    """Browser checks, scripts and tests: the same rows, from CHECK_ROOTS."""
    out: dict[str, list[tuple[str, str]]] = {}
    for root, _label in CHECK_ROOTS:
        rows = []
        for dirpath, dirnames, filenames in os.walk(REPO / root):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS - {"__tests__"})
            for name in filenames:
                p = Path(dirpath) / name
                if p.suffix in JS_EXT | {".py", ".sh"} and p.stat().st_size:
                    rows.append((p.relative_to(REPO).as_posix(), _check_summary(p)))
        out[root] = sorted(rows)
    return out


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
    for root, label in ROOTS + CHECK_ROOTS:
        if root not in data:
            continue
        parts += [f"### {label}", "", "| קובץ | מה הוא עושה (מהכותרת) |", "|---|---|"]
        prefix = root + "/"
        for rel, summ in data[root]:
            parts.append(f"| `{rel[len(prefix):]}` | {summ or NO_HEADER} |")
        parts.append("")
    return "\n".join(parts)



def _matches(data: dict[str, list[tuple[str, str]]], words: list[str]) -> list[str]:
    needles = [w.lower() for w in words if w.strip()]
    hits = []
    for rows in data.values():
        for rel, summ in rows:
            hay = f"{rel} {summ}".lower()
            n = sum(needle in hay for needle in needles)
            if n:
                hits.append((-n, rel, f"{rel} — {summ or NO_HEADER}"))
    return [row for _n, _rel, row in sorted(hits)]


def search(words: list[str]) -> list[str]:
    """Code rows whose path or summary contains any of the words, best match first."""
    return _matches(collect(), words)


def search_checks(words: list[str]) -> tuple[list[str], list[str]]:
    """The same over (browser checks and scripts, tests)."""
    data = collect_checks()
    tools = {k: v for k, v in data.items() if k not in TEST_ROOTS}
    tests = {k: v for k, v in data.items() if k in TEST_ROOTS}
    return _matches(tools, words), _matches(tests, words)


def main(argv: list[str]) -> int:
    if not argv:
        print(render(collect() | collect_checks()))
        return 0
    tools, tests = search_checks(argv)
    for title, rows in (
        ("Code", search(argv)),
        ("Browser checks and scripts", tools),
        ("Tests", tests),
    ):
        print(f"## {title}: {len(rows) or 'none'}")
        print("\n".join(rows[:SHOWN]))
        if len(rows) > SHOWN:
            print(f"… {len(rows) - SHOWN} more: add a word")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
