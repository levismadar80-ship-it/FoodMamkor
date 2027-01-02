#!/usr/bin/env python3
"""
Module:   plain_quotes_docs
Purpose:  Turn the angle quotes «…» into plain " in the instruction files a
          session reads, so it writes the way the site does (docs/COPY_STYLE.md §8).
Touches:  tracked *.md outside SKIP. Marks only, never a word.
Does NOT: change records of what was said or decided (SKIP), generated files,
          «מאשרים» (.claude/hooks/agent_guardrails.py looks for it with these
          marks), a bare pair that shows the mark itself, or a legal text the
          site still shows with them.
Related:  scripts/codemods/plain_quotes.py (the texts people see).
History:  MEH-4467 (creation; Sapir approved the instruction files 31/12/2026).

Safe to run again after a merge:  python3 scripts/codemods/plain_quotes_docs.py
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKIP = re.compile(
    r"^docs/(archive|audits|ci|decisions|legal|overnight|release/(anchors|anchor-plan|verified|whats)"
    r"|research|rules-history|rules-notes|INCIDENTS)"
    r"|^docs/(CHANGELOG|CI_CATALOG|DB_SCHEMA|TECH_DEBT|media-archive|i18n-migration-plan)"
    r"|^docs/(COPY_STYLE|qa/conversion-progress|qa/manual-testing-tiers|testing/2026)|(^|/)HANDOFF|^qa-artifacts/|^\.ai/|^\.claude/hooks/"
)
KEEP = re.compile(r"«מאשרים»|«\s*»")
# A quote never runs past its paragraph, its table row or its list item.
BLOCK = re.compile(r"(\n[ \t]*\n|\n(?=\s*(?:\||[-*#] |\d+\. )))")
LETTER = re.compile(r"[^\W_]")


def legal_texts() -> list[str]:
    """Texts of he.json that keep their marks: the versioned legal ones."""
    found: list[str] = []

    def walk(node: object) -> None:
        if isinstance(node, dict):
            for child in node.values():
                walk(child)
        elif isinstance(node, str) and "«" in node:
            found.append(node)

    walk(json.loads((ROOT / "frontend/messages/he.json").read_text(encoding="utf-8")))
    return found


def is_quote(text: str, at: int) -> bool:
    """A plain " that opens or closes a quote: not the one inside סה"כ."""
    around = text[max(0, at - 1) : at] + text[at + 1 : at + 2]
    return len(around) < 2 or not all(LETTER.match(c) for c in around)


def fix_block(text: str, legal: list[str]) -> str:
    kept = {i for m in KEEP.finditer(text) for i in (m.start(), m.end() - 1)}
    for m in re.finditer(r"`[^`]*«[^`]*`", text):
        words = m[0].strip("`…")
        if any(words in t or t in words for t in legal):
            kept |= set(range(m.start(), m.end()))
    out = list(text)
    depth = 0
    plain = False  # inside a plain "…" that the writer typed
    for i, char in enumerate(text):
        if char == "\n":
            plain = plain and depth > 0
        if i in kept:
            continue
        if char == '"' and is_quote(text, i):
            if depth:
                out[i] = "'"
            else:
                plain = not plain
        elif char == "«":
            out[i] = "'" if depth or plain else '"'
            depth += 1
        elif char == "»":
            depth = max(0, depth - 1)
            out[i] = "'" if depth or plain else '"'
    return "".join(out)


def fix(text: str, legal: list[str]) -> str:
    return "".join(fix_block(part, legal) for part in BLOCK.split(text))


def main() -> int:
    run = subprocess.run(["git", "ls-files", "-z", "--", "*.md"], cwd=ROOT, capture_output=True, text=True, check=True)
    legal = legal_texts()
    changed = 0
    for name in run.stdout.split("\0"):
        path = ROOT / name
        if not name or SKIP.search(name) or path.is_symlink():
            continue
        text = path.read_text(encoding="utf-8")
        new = fix(text, legal)
        if new != text:
            path.write_text(new, encoding="utf-8", newline="")
            changed += 1
    print(f"changed {changed} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
