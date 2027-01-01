#!/usr/bin/env python3
"""
Module:   memory_rules_sweep
Purpose:  List standing rules that live only in one account's project memory,
          so they can move into the repo where both accounts read them, and
          fail when the memory index is close to the size where it is cut.
          Also list every line that still carries a sentence Sapir replaced
          (scripts/checks/retired-wording.tsv). Works on Drive documents too:
          put their text in the same folder as drive-*.md.
Touches:  nothing — reads an exported folder and this checkout.
Does NOT: export memory (a thread does that with memory_list + memory_read)
          or move rules (a docs-only PR does, docs/STANDING_RULES.md).
History:  MEH-4604 (creation, 16/12/2026; index size, 24/12/2026).


Sapir works from two Claude accounts. Project memory belongs to one account,
so a rule saved only there is lost on the other. Her rules live in the repo
(docs/STANDING_RULES.md «Where a rule goes»); memory may keep a pointer.

Input: a folder of memory documents exported by a thread (memory_list +
memory_read, one .md file per document, MEMORY.md included).
Output: one line per rule-like entry that has no pointer to the repo, and one
line when MEMORY.md is over INDEX_MAX_BYTES. A new session loads only the first
25 KB of it (code.claude.com/docs/en/memory); on 24/12/2026 it was 32 KB and
its end reached no session. Details belong in area-*.md documents. Those are
lists, so each bullet (with its continuation lines) is judged on its own; one
bullet's `Repo:` pointer does not cover its neighbours, and a [[link]] does not
excuse a rule written beside it.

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

WHO = re.compile(r"\b(Sapir|Smadar)\b|ספיר")
RULE = re.compile(
    r"\b(standing|rules?|from now on|always|never|must)\b|תמיד|מעכשיו|אסור|כלל|אף פעם",
    re.IGNORECASE,
)
POINTER = re.compile(r"(?:Repo|repo):\s*`?([\w./\-]*[\w/])`?")
LINK = re.compile(r"\[\[[^\]]+\]\]")


def _has_live_pointer(text: str) -> bool:
    return any((REPO / m).exists() for m in POINTER.findall(text))


def _rule_like(text: str) -> bool:
    return bool(WHO.search(text) and RULE.search(text))


# Half of the 25 KB that load, so a few weeks of new lines still fit.
INDEX_MAX_BYTES = 12_000

BULLET = re.compile(r"^\s*(?:[-*]|\d+[.)])\s")


def _units(path: Path, text: str) -> list[tuple[int, str]]:
    """The index: by line. Area lists: by bullet, other text by paragraph. The rest: by paragraph."""
    lines = text.splitlines()
    if path.name == "MEMORY.md":
        return [(n, l) for n, l in enumerate(lines, 1) if BULLET.match(l) and not LINK.search(l)]
    per_bullet = path.name.startswith("area-")
    units, start, buf = [], 1, []
    for n, line in enumerate(lines + [""], 1):
        if per_bullet and buf and BULLET.match(line):
            units.append((start, "\n".join(buf)))
            buf = []
        if line.strip():
            if not buf:
                start = n
            buf.append(line)
        elif buf:
            units.append((start, "\n".join(buf)))
            buf = []
    return units


def _retired() -> list[tuple[str, re.Pattern[str], re.Pattern[str] | None]]:
    """Rows of retired-wording.tsv: id, old wording, same-line exception."""
    rows = []
    for line in (REPO / "scripts/checks/retired-wording.tsv").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        cols = [c.replace("[[:space:]]", r"\s") for c in line.split("\t")]
        ok = None if cols[5].strip() == "-" else re.compile(cols[5].strip(), re.IGNORECASE)
        rows.append((cols[0], re.compile(cols[1], re.IGNORECASE), ok))
    return rows


def sweep(folder: Path) -> list[str]:
    findings: list[str] = []
    retired = _retired()
    for path in sorted(folder.glob("*.md")):
        text = path.read_text(encoding="utf-8")
        size = len(text.encode("utf-8"))
        for n, line in enumerate(text.splitlines(), 1):
            for rid, old, ok in retired:
                if old.search(line) and not (ok and ok.search(line)) and "retired-ok:" not in line:
                    findings.append(f"{path.name}:{n}: replaced wording [{rid}]: {line.strip()[:120]}")
        if path.name.startswith("drive-"):
            continue
        if path.name == "MEMORY.md" and size > INDEX_MAX_BYTES:
            findings.append(
                f"{path.name}:0: index is {size} bytes, over {INDEX_MAX_BYTES}: "
                "move its oldest lines, word for word, into their area-*.md document"
            )
        for n, unit in _units(path, text):
            if _rule_like(unit) and not _has_live_pointer(unit):
                first = unit.strip().splitlines()[0][:120]
                findings.append(f"{path.name}:{n}: rule only in memory: {first}")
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
        "rule-moved.md": f"---\nname: y\n---\nSapir rule. Repo: {real}.\n\nPR #1 is open.\n",
        "mixed.md": f"---\nname: w\n---\nSmadar rules: X. Repo: {real}\n\nSapir: never do Y.\n",
        "area-x.md": (
            "---\nname: area-x\n---\n"
            f"- 8/12 Sapir standing rule, moved. Repo: {real}\n"                # pointer, ok
            "- 9/12 Sapir: always do Z.\n"                                      # flagged alone
            "- [[some-doc]] 9/12 Sapir: never do W.\n"                          # a link is no excuse
            "- 10/12 Sapir said:\n"                                             # flagged with
            "  never do V.\n"                                                   # its continuation
            "- PR #2 is open.\n"
            "\nSapir: never do U.\n"                                            # prose, flagged
        ),
        "state.md": "---\nname: z\n---\nPR #6600 waits for CI.\n",
        "old.md": "קונים ישירות מהם\nקונים ישירות מהם (retired-ok: quote)\n",  # line 1 flagged
        "drive-x.md": "Sapir: always do Z.\nביקורת מאומתת\n",                  # only line 2; retired-ok: self-test sample
    }
    with tempfile.TemporaryDirectory() as d:
        for name, body in cases.items():
            Path(d, name).write_text(body, encoding="utf-8")
        got = sweep(Path(d))
    want = {"MEMORY.md:1", "MEMORY.md:5", "rule-only.md:1", "mixed.md:6", "area-x.md:5", "area-x.md:6", "area-x.md:7", "area-x.md:11", "old.md:1", "drive-x.md:2"}
    seen = {f.split(": ", 1)[0] for f in got}
    if seen != want:
        print(f"self-test FAILED: want {sorted(want)}, got {sorted(seen)}")
        return 1
    # Hebrew letters are two bytes: the limit is in bytes, not characters.
    for body, over in (("א" * (INDEX_MAX_BYTES // 2), False), ("א" * (INDEX_MAX_BYTES // 2 + 1), True)):
        with tempfile.TemporaryDirectory() as d:
            Path(d, "MEMORY.md").write_text(body, encoding="utf-8")
            if bool(sweep(Path(d))) != over:
                print(f"self-test FAILED: index size, expected over={over}")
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
    print(f"memory documents read: {len(list(folder.glob('*.md')))} · findings: {len(found)}")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
