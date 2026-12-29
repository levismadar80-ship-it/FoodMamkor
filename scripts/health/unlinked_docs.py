#!/usr/bin/env python3
"""
Module:   unlinked_docs.py
Purpose:  List the documents under docs/ that no living file points to, so a
          dead one is found and removed instead of being read as true. Dead
          means: no file names it, or only a log or an old report does.
Touches:  nothing; reads tracked files.
Does NOT: delete, judge whether a document is still right, or fail a PR. A
          document found here is removed only after someone reads it for work
          that is still open.
Related:  scripts/health/weekly-repo-health.sh (section 7) ·
          docs/ARCHITECTURE.md §4 and §5 (where a living document is named) ·
          docs/decisions/ADR-035-one-home-per-fact.md
History:  28/12/2026 (Sapir: «אז בוא נעשה כמו open ai»): 147 documents had
          names like audit, check or debt, and the tracker of what was checked
          was hard to find among them. The pattern: OpenAI's «doc-gardening»
          and Google's «delete dead documentation».

Usage: python3 scripts/health/unlinked_docs.py [--self-test]
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# A mention here records that the document once existed; it does not use it.
LOG = re.compile(r"(^|/)(CHANGELOG|HANDOFF)[^/]*\.md$|^docs/(archive|audits)/")
# Read by their folder, not by name.
BY_FOLDER = re.compile(
    r"^docs/(archive|decisions|features|incidents|reviews|templates)/|(^|/)(README|CLAUDE)\.md$"
)


def dead(files: dict[str, str]) -> dict[str, str]:
    """{document: why} for the documents nothing living points to. Pure."""
    out = {}
    for doc in sorted(files):
        if not re.match(r"docs/.*\.md$", doc) or BY_FOLDER.search(doc):
            continue
        name = doc.rsplit("/", 1)[-1]
        named_in = [f for f, text in files.items() if f != doc and name in text]
        if not named_in:
            out[doc] = "nothing names it"
        elif all(LOG.search(f) for f in named_in):
            out[doc] = f"named only in a log or an old report ({len(named_in)})"
    return out


def tracked() -> dict[str, str]:
    names = subprocess.run(
        ["git", "-c", "core.quotepath=off", "grep", "-lIF", ".md"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    names += subprocess.run(
        ["git", "-c", "core.quotepath=off", "ls-files", "docs/*.md"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    return {
        n: (ROOT / n).read_text(encoding="utf-8", errors="ignore")
        for n in set(names)
        if (ROOT / n).is_file()
    }


def self_test() -> int:
    files = {
        "CLAUDE.md": "read docs/LIVE.md",
        "docs/LIVE.md": "",
        "docs/DEAD.md": "I am DEAD.md",
        "docs/OLD.md": "",
        "docs/CHANGELOG.md": "wrote OLD.md",
        "docs/decisions/ADR-1.md": "",
    }
    got = set(dead(files)) - {"docs/CHANGELOG.md"}
    ok = got == {"docs/DEAD.md", "docs/OLD.md"}
    print("unlinked_docs self-test: " + ("PASS" if ok else f"FAIL {got}"))
    return 0 if ok else 1


def main() -> int:
    if "--self-test" in sys.argv:
        return self_test()
    files = tracked()
    total = sum(1 for f in files if re.match(r"docs/.*\.md$", f))
    if total < 100:
        print(f"ERROR: read only {total} documents; the scan is void")
        return 1
    found = dead(files)
    for doc, why in found.items():
        print(f"  {doc}: {why}")
    print(f"unlinked docs: {len(found)} of {total}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
