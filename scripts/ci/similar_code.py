#!/usr/bin/env python3
"""
Module:   similar_code
Purpose:  Find code written again in other words. `pr`: warn when a PR adds a
          function with the structure of one that exists. `weekly`: list pairs
          of functions that do the same job, for someone to read: only pairs
          with a function written or changed in the last DAYS days, so nobody
          reads the same pair twice.
Touches:  runs jscpd (MIT, pinned below) with npx; writes one report file.
Does NOT: fail a PR, change code, or send code anywhere. The weekly model runs
          on the runner itself.
Related:  scripts/checks/clone-ratchet.sh (copied lines, blocks a PR),
          .github/workflows/similar-code.yml (`pr`),
          .github/workflows/recurring-checks.yml, job similar_code (`weekly`).
History:  MEH-4467 (creation, Sapir 25/12/2026); 29/12: the first weekly run
          found 1,734 pairs and showed the top 40, of which 37 were Playwright
          tests. Test files left the weekly list (scripts/code_index.py covers
          them) and old pairs too.

Usage:
    python3 scripts/ci/similar_code.py pr <base ref>
    python3 scripts/ci/similar_code.py weekly <report.md>
    python3 scripts/ci/similar_code.py --self-test
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

JSCPD = "jscpd@5.4.4"
PATHS = ["backend/app", "frontend/app", "frontend/components", "frontend/lib", "frontend/e2e"]
# 85% of the structure in common, and big enough to be worth one owner: below
# 60 nodes most pairs are two-line wrappers.
SIMILAR = ["--similarity=0.85", "--kind", "similar", "--min-nodes", "60"]
SEMANTIC = ["--semantic", "--semantic-download", "--semantic-scope", "same", "--kind", "semantic", "--min-nodes", "60"]
# frontend/e2e is out: its helpers repeat by design and filled the whole list.
WEEKLY_PATHS = [p for p in PATHS if p != "frontend/e2e"]
DAYS = 8  # the job runs weekly; one day over, for a late run
LOW = 0.80  # below it, the 26/12 reading found no real copies
TOP = 300  # the issue holds 60,000 characters


def scan(args: list[str], cwd: Path, paths: list[str]) -> list[dict]:
    tool = ["npx", "--yes", JSCPD]
    with tempfile.TemporaryDirectory() as out:
        run = subprocess.run(
            [*tool, *args, "--ignore", "**/generated/**", "--reporters", "json", "--output", out, *paths],
            cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        report = Path(out) / "jscpd-report.json"
        if run.returncode or not report.is_file():
            sys.exit(f"similar-code: jscpd did not finish (exit {run.returncode}):\n{run.stdout[-3000:]}")
        data = json.loads(report.read_text(encoding="utf-8"))
    if not data["statistics"]["total"]["sources"]:
        sys.exit("similar-code: jscpd read no files, so nothing was checked.")
    return data["duplicates"]


def place(side: dict) -> str:
    return f"{side['name']}:{side['start']}-{side['end']}"


def new_pairs(base: str, cwd: Path, paths: list[str]) -> list[dict]:
    # jscpd scans the base ref's tree the same way and marks what is not in it.
    return [d for d in scan([*SIMILAR, "--baseline-from-ref", base, "--new-only"], cwd, paths) if d.get("isNew")]


def pr(base: str) -> int:
    pairs = new_pairs(base, Path.cwd(), PATHS)
    for d in pairs:
        a, b = d["firstFile"], d["secondFile"]
        print(f"::warning file={b['name']},line={b['start']}::similar-code: {place(b)} has the structure of {place(a)} "
              f"({round(d.get('similarity', 0) * 100)}%). Can one of them serve both? If not, say why on the Reuse: line.")
    print(f"similar-code: {len(pairs)} new pair(s) of functions with the same structure (does not fail the PR).")
    return 0


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, stdout=subprocess.PIPE, text=True, check=True).stdout.strip()


def changed_lines(base: str, cwd: Path, paths: list[str]) -> dict[str, list[range]]:
    """The lines added or changed since `base`, per file."""
    found: dict[str, list[range]] = {}
    name = ""
    for line in git(cwd, "-c", "core.quotePath=false", "diff", "-M", "-U0", "--no-ext-diff", base, "--", *paths).splitlines():
        if line.startswith("+++ "):
            name = line.removeprefix("+++ ").removeprefix("b/").rstrip("\t")
        elif hunk := re.match(r"@@ -\S+ \+(\d+)(?:,(\d+))? @@", line):
            start, count = int(hunk[1]), int(hunk[2] or 1)
            found.setdefault(name, []).append(range(start, start + count))
    return found


def is_changed(side: dict, changed: dict[str, list[range]]) -> bool:
    return any(r.start <= side["end"] and side["start"] < r.stop for r in changed.get(side["name"], []))


def week_ago(cwd: Path) -> str | None:
    """The commit of DAYS days ago. CI clones one commit, so the history is
    fetched first; None when that fails, and then every pair is listed."""
    try:
        if git(cwd, "rev-parse", "--is-shallow-repository") == "true":
            git(cwd, "fetch", "-q", "--shallow-since=21 days ago", "origin", git(cwd, "rev-parse", "HEAD"))
        return git(cwd, "rev-list", "-1", f"--before={DAYS} days ago", "HEAD") or None
    except subprocess.CalledProcessError:
        return None


def weekly(report: str) -> int:
    cwd = Path.cwd()
    base = week_ago(cwd)
    changed = changed_lines(base, cwd, WEEKLY_PATHS) if base else {}
    found = [d for d in scan(SEMANTIC, cwd, WEEKLY_PATHS) if d.get("similarity", 0) >= LOW]
    pairs = [d for d in found if not base or is_changed(d["firstFile"], changed) or is_changed(d["secondFile"], changed)]
    pairs.sort(key=lambda d: -d.get("similarity", 0))
    what = f"שבהם פונקציה נכתבה או השתנתה ב-{DAYS} הימים האחרונים" if base else "(ההיסטוריה לא נטענה, ולכן אלה כל הזוגות, גם ישנים)"
    lines = [f"נמצאו {len(pairs)} זוגות של פונקציות שנראה שעושות אותו דבר, {what}. בסך הכול יש באתר {len(found)} זוגות כאלה.",
             *([f"מוצגים {TOP} הקרובים ביותר."] if len(pairs) > TOP else []),
             "זו רשימה לקריאה: לפני שמאחדים, פותחים את שתי הפונקציות ובודקים שהן באמת עושות אותו דבר.", "",
             "| קרבה | פונקציה | דומה לה |", "|---|---|---|"]
    lines += [f"| {round(d.get('similarity', 0) * 100)}% | `{place(d['firstFile'])}` | `{place(d['secondFile'])}` |" for d in pairs[:TOP]]
    Path(report).write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"similar-code: {len(pairs)} pairs changed since {base}, of {len(found)}; report in {report}")
    return 0


def self_test() -> int:
    """A function added in other names must be found, and an unrelated one must not."""
    first = ("export function totalOf(items, fee) {\n  let sum = 0;\n  for (const item of items) {\n"
             "    if (item.active && item.qty > 0) {\n      sum += item.price * item.qty;\n    }\n  }\n"
             "  if (sum > fee.min) {\n    sum += sum * fee.rate;\n  }\n  return Math.round(sum);\n}\n")
    again = first
    for old, new in (("totalOf", "basketSum"), ("items", "rows"), ("item", "row"), ("sum", "amount"), ("fee", "extra")):
        again = again.replace(old, new)
    other = ("export function initials(name) {\n  const words = name.trim().split(' ');\n  while (words.length > 2) words.pop();\n"
             "  return words.map((w) => w[0].toUpperCase()).join('') || '?';\n}\n")
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        run = ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"]
        (root / "src").mkdir()
        (root / "src/a.js").write_text(first, encoding="utf-8")
        for step in (["init", "-q"], ["add", "."], ["commit", "-qm", "base"]):
            subprocess.run([*run, *step], cwd=root, check=True)
        (root / "src/b.js").write_text(other, encoding="utf-8")
        quiet = new_pairs("HEAD", root, ["src"])
        (root / "src/c.js").write_text(again, encoding="utf-8")
        found = new_pairs("HEAD", root, ["src"])
        # The weekly list: a changed line counts for the function that holds it.
        (root / "src/a.js").write_text("// one\n// two\n" + first.replace("let sum = 0", "let sum = 1"), encoding="utf-8")
        changed = changed_lines("HEAD", root, ["src"])
        hit, miss = ({"name": "src/a.js", "start": start, "end": end} for start, end in ((3, 14), (6, 14)))
        by_line = is_changed(hit, changed) and not is_changed(miss, changed) and not is_changed({**hit, "name": "src/b.js"}, changed)
    ok = not quiet and len(found) == 1 and by_line
    print(f"similar-code self-test: {'OK' if ok else 'FAILED'} (unrelated: {len(quiet)}, written again: {len(found)}, changed lines: {'OK' if by_line else 'wrong'})")
    return 0 if ok else 1


if __name__ == "__main__":
    match sys.argv[1:]:
        case ["--self-test"]:
            sys.exit(self_test())
        case ["pr", ref]:
            sys.exit(pr(ref))
        case ["weekly", path]:
            sys.exit(weekly(path))
        case _:
            sys.exit(__doc__)
