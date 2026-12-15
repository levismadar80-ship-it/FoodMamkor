#!/usr/bin/env python3
"""Find standing rules that live only in project memory (MEH-4604).

Sapir works from two Claude accounts. Project memory belongs to one account,
so a rule saved only there is lost on the other. Her rules live in the repo
(docs/STANDING_RULES.md «Where a rule goes»); memory may keep a pointer.

Input: a folder of memory documents exported by a thread (memory_list +
memory_read, one .md file per document, MEMORY.md included).
Output: one line per rule-like entry that has no pointer to the repo.

A memory entry is rule-like when it names Sapir (or ספיר) and carries a rule
word (rule, standing, always, never, from now on, תמיד, מעכשיו, ...).
It is fine when it carries a pointer: `Repo: <path>` (or `→ repo: <path>`)
whose path exists in this checkout. An index bullet that links a document
with [[name]] is judged through that document, not on its own.

Usage:
  python3 -I scripts/ops/memory_rules_sweep.py <export-dir>   # exit 1 on findings
  python3 -I scripts/ops/memory_rules_sweep.py --self-test
"""
from __future__ import annotations

import re
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]

WHO = re.compile(r"\bSapir\b|ספיר")
RULE = re.compile(
    r"\b(standing|rule|from now on|always|never|must)\b|תמיד|מעכשיו|אסור|כלל|אף פעם",
    re.IGNORECASE,
)
POINTER = re.compile(r"(?:Repo|repo):\s*`?([\w./\-]+)`?")
LINK = re.compile(r"\[\[[^\]]+\]\]")


def _has_live_pointer(text: str) -> bool:
    return any((REPO / m).exists() for m in POINTER.findall(text))


def _rule_like(text: str) -> bool:
    return bool(WHO.search(text) and RULE.search(text))


def sweep(folder: Path) -> list[str]:
    findings: list[str] = []
    for path in sorted(folder.glob("*.md")):
        text = path.read_text(encoding="utf-8")
        if path.name == "MEMORY.md":
            for n, line in enumerate(text.splitlines(), 1):
                if not line.lstrip().startswith("-") or LINK.search(line):
                    continue
                if _rule_like(line) and not _has_live_pointer(line):
                    findings.append(f"{path.name}:{n}: rule only in memory: {line.strip()[:120]}")
        elif _rule_like(text) and not _has_live_pointer(text):
            findings.append(f"{path.name}:1: rule only in memory (add it to the repo, then a `Repo: <path>` line)")
    return findings


def self_test() -> int:
    """Known cases first; a sweep that finds nothing here is broken."""
    real = "docs/STANDING_RULES.md"
    assert (REPO / real).exists(), f"anchor file {real} is missing"
    cases = {
        "MEMORY.md": (
            "- 9/12 Sapir: always send the draft post with the consent ask.\n"  # flagged
            f"- 9/12 Sapir: never emoji. Repo: {real}\n"                        # pointer, ok
            "- [[some-doc]] 8/12 Sapir standing rule, see the doc.\n"           # judged via doc
            "- DNS for the site is in Cloudflare.\n"                            # not a rule
            "- Sapir rule moved. Repo: docs/NOT_A_FILE.md\n"                    # dead pointer, flagged
        ),
        "rule-only.md": "---\nname: x\n---\n15/12 Sapir standing rule: compare phone and desktop.\n",
        "rule-moved.md": f"---\nname: y\n---\nSapir rule. Repo: {real}\n",
        "state.md": "---\nname: z\n---\nPR #6600 waits for CI.\n",
    }
    with tempfile.TemporaryDirectory() as d:
        for name, body in cases.items():
            Path(d, name).write_text(body, encoding="utf-8")
        got = sweep(Path(d))
    want = {"MEMORY.md:1", "MEMORY.md:5", "rule-only.md:1"}
    seen = {f.split(": ", 1)[0] for f in got}
    if seen != want:
        print(f"self-test FAILED: want {sorted(want)}, got {sorted(seen)}")
        return 1
    print(f"self-test ok: {len(got)} findings, as expected")
    return 0


def main(argv: list[str]) -> int:
    if argv[1:] == ["--self-test"]:
        return self_test()
    if len(argv) != 2 or not Path(argv[1]).is_dir():
        print(__doc__)
        return 2
    if self_test() != 0:
        print("self-test failed: every result below is void")
        return 1
    folder = Path(argv[1])
    found = sweep(folder)
    for f in found:
        print(f)
    print(f"memory documents read: {len(list(folder.glob('*.md')))} · rules only in memory: {len(found)}")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
