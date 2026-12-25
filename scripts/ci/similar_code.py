#!/usr/bin/env python3
"""
Module:   similar_code
Purpose:  Find code written again in other words. `pr`: warn when a PR adds a
          function with the structure of one that exists. `weekly`: list pairs
          of functions that do the same job, for someone to read.
Touches:  runs jscpd (MIT, pinned below) with npx; writes one report file.
Does NOT: fail a PR, change code, or send code anywhere. The weekly model runs
          on the runner itself.
Related:  scripts/checks/clone-ratchet.sh (copied lines, blocks a PR),
          .github/workflows/similar-code.yml (`pr`),
          .github/workflows/recurring-checks.yml, job similar_code (`weekly`).
History:  MEH-4467 (creation, Sapir 25/12/2026).

Usage:
    python3 scripts/ci/similar_code.py pr <base ref>
    python3 scripts/ci/similar_code.py weekly <report.md>
    python3 scripts/ci/similar_code.py --self-test
JSCPD=<path> uses an installed copy instead of npx.
"""
from __future__ import annotations

import json
import os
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
TOP = 40


def scan(args: list[str], cwd: Path, paths: list[str]) -> list[dict]:
    tool = [os.environ["JSCPD"]] if os.environ.get("JSCPD") else ["npx", "--yes", JSCPD]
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


def weekly(report: str) -> int:
    pairs = sorted(scan(SEMANTIC, Path.cwd(), PATHS), key=lambda d: -d.get("similarity", 0))
    lines = [f"נמצאו {len(pairs)} זוגות של פונקציות שנראה שעושות אותו דבר. אלה {min(TOP, len(pairs))} הקרובים ביותר.",
             "זו רשימה לקריאה: לפני שמאחדים, פותחים את שתי הפונקציות ובודקים שהן באמת עושות אותו דבר.", "",
             "| קרבה | פונקציה | דומה לה |", "|---|---|---|"]
    lines += [f"| {round(d.get('similarity', 0) * 100)}% | `{place(d['firstFile'])}` | `{place(d['secondFile'])}` |" for d in pairs[:TOP]]
    Path(report).write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"similar-code: {len(pairs)} pairs, report in {report}")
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
        git = ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"]
        (root / "src").mkdir()
        (root / "src/a.js").write_text(first, encoding="utf-8")
        for step in (["init", "-q"], ["add", "."], ["commit", "-qm", "base"]):
            subprocess.run([*git, *step], cwd=root, check=True)
        (root / "src/b.js").write_text(other, encoding="utf-8")
        quiet = new_pairs("HEAD", root, ["src"])
        (root / "src/c.js").write_text(again, encoding="utf-8")
        found = new_pairs("HEAD", root, ["src"])
    ok = not quiet and len(found) == 1
    print(f"similar-code self-test: {'OK' if ok else 'FAILED'} (unrelated: {len(quiet)}, written again: {len(found)})")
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
