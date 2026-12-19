#!/usr/bin/env python3
"""usage_report.py — which skills the merged PRs say they ran, and which repo
skills no PR named.

Usage:
    python scripts/skills/usage_report.py [--days N]   # default 30
    python scripts/skills/usage_report.py --self-test

Why (MEH-4731, 19/12/2026): Anthropic's guidance on skills is to measure how
often each one runs, so a skill that never triggers can be fixed or dropped
(claude.com/blog/lessons-from-building-claude-code-how-we-use-skills). The
session hook (agent_guardrails.py mark-skill) records what one session ran,
but that record does not outlive the session. The `Skills:` line of every
merged PR (workflow rule 43, checked by pr_skills_gate.py) does.

Reads every `Skills:` line of a body (the gate reads the first one).
Prints: the PR count, each named skill with its count (plugin skills such as
`legal:vendor-check` keep their full name), then the repo skills under
.claude/skills/ that no PR named. Items marked «not run», «n/a» or «לא» are
not counted.

Touches: nothing — read-only. Reads merged PRs through `gh api` search.
Does NOT: see skills a session ran without writing them on the line, nor a
week with more than 1,000 merged PRs (it says so if one hits the search cap).
Words on the line that name no repo skill, command or plugin skill are dropped.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import subprocess
import time
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REPO = "levismadar80-ship-it/foodmamkor"
SKILLS_LINE = re.compile(r"^[ \t>*_-]*Skills\**\s*:\s*(.+)$", re.MULTILINE | re.IGNORECASE)
NOT_RUN = re.compile(r"^\W{0,3}(n/a|not\b|none\b|לא\b)", re.IGNORECASE)
NAME = re.compile(r"\s*[`*]*([a-z0-9][a-z0-9:-]*[a-z0-9])`?(.*)$")


def names_in(body: str) -> list[str]:
    """Skills a PR body's `Skills:` line(s) say ran, first word of each item."""
    out: list[str] = []
    for line in SKILLS_LINE.findall(body or ""):
        if re.match(r"\W*(none|n/a)\b", line, re.IGNORECASE):
            continue
        for item in re.split(r"[,;]", line):
            m = NAME.match(item)
            if m and not NOT_RUN.match(m.group(2)) and m.group(1) not in out:
                out.append(m.group(1))
    return out


def norm(name: str) -> str:
    """`frontend-design:frontend-design` is the repo skill `frontend-design`
    to pr_skills_gate; any other plugin name keeps its prefix."""
    head, _, tail = name.rpartition(":")
    return tail if head and head.split(":")[-1] == tail else name


def merged_bodies(days: int) -> tuple[list[str], bool]:
    """Bodies of PRs merged in the last `days` days, read one week at a time
    so each search stays under the API's 1,000-result cap."""
    bodies: list[str] = []
    capped = False
    end = dt.date.today()
    start = end - dt.timedelta(days=days)
    while start <= end:
        stop = min(start + dt.timedelta(days=6), end)
        b, c = _search(f"repo:{REPO} is:pr is:merged merged:{start}..{stop}")
        bodies += b
        capped = capped or c
        start = stop + dt.timedelta(days=1)
    return bodies, capped


def _search(q: str) -> tuple[list[str], bool]:
    bodies: list[str] = []
    capped = False
    for page in range(1, 11):
        time.sleep(2)  # search API: 30 calls a minute
        res = subprocess.run(
            ["gh", "api", "-X", "GET", "search/issues", "-f", f"q={q}",
             "-f", "per_page=100", "-f", f"page={page}"],
            capture_output=True, text=True,
        )
        if res.returncode != 0:
            sys.exit(f"gh api failed: {res.stderr.strip()[:300]}")
        data = json.loads(res.stdout)
        capped = capped or bool(data.get("incomplete_results"))
        items = data.get("items", [])
        bodies += [i.get("body") or "" for i in items]
        if len(items) < 100:
            break
        capped = page == 10
    return bodies, capped


def repo_skills() -> list[str]:
    d = ROOT / ".claude" / "skills"
    return sorted(p.name for p in d.iterdir()) if d.is_dir() else []


def known() -> set[str]:
    """Repo skills and commands, the names a `Skills:` item can mean (the
    same set as pr_skills_gate.known_skills). A name with a colon is a plugin
    skill and always counts."""
    names = set(repo_skills())
    cmd = ROOT / ".claude" / "commands"
    if cmd.is_dir():
        names |= {p.stem for p in cmd.glob("*.md")} | {p.name for p in cmd.iterdir() if p.is_dir()}
    return names


def self_test() -> int:
    body = ("Skills: `critique`, polish; seo-audit not run — docs only, "
            "legal:vendor-check\nSkills: none fit — config")
    got = names_in(body)
    want = ["critique", "polish", "legal:vendor-check"]
    if norm("frontend-design:frontend-design") != "frontend-design" or norm("marketing:seo-audit") != "marketing:seo-audit":
        print("FAIL self-test: norm")
        return 1
    if got != want or "the" in {n for n in got if n in known()}:
        print(f"FAIL self-test: {got} != {want}")
        return 1
    print("PASS self-test")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args()
    if a.self_test:
        return self_test()
    bodies, capped = merged_bodies(a.days)
    counts: Counter[str] = Counter()
    ok = known()
    for b in bodies:
        counts.update(norm(n) for n in names_in(b) if ":" in n or n in ok)
    print(f"{len(bodies)} merged PRs in the last {a.days} days"
          + (" (a search hit its cap or timed out: some PRs are missing)" if capped else ""))
    for name, n in counts.most_common():
        print(f"{n:5d}  {name}")
    named = set(counts)
    unused = [s for s in repo_skills() if s not in named]
    print(f"\nRepo skills no PR named ({len(unused)}): " + ", ".join(unused))
    return 0


if __name__ == "__main__":
    sys.exit(main())
