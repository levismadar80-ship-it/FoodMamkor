#!/usr/bin/env python3
"""
Module:   slow_tests
Purpose:  Find tests that are getting close to their time limit, before one of
          them times out. Reads how long each test took in the last CI runs and
          writes the worst ones as entries for scripts/ci/flaky-to-linear.mjs,
          which opens one Linear card per test.
Touches:  reads GitHub Actions logs through `gh api`; writes one JSON file.
Does NOT: fail a PR, or judge by one run: the same test took 22 s and 44 s on
          the same night (30/12/2026), only because of the runner.
Related:  .github/workflows/recurring-checks.yml, job slow_tests (weekly);
          .github/workflows/pr-checks.yml (`--durations=15`, `--timeout=60`).
History:  MEH-4467 (creation, Sapir 31/12/2026): a test grew from 16 s to 60 s
          in four weeks. Every run printed it, and nobody read the log.

Usage:
    python3 scripts/ops/slow_tests.py <entries.json>     # needs GH_TOKEN
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[2]
RUNS = 10  # runs read each week
MIN_RUNS = 3  # fewer than this says nothing about a test
SHARE = 0.5  # of its limit
MOST = 5  # cards a week, the closest to their limit first
PYTEST_LIMIT = 60.0  # pr-checks.yml --timeout
VITEST_LIMIT = 5.0  # vitest's own default; vitest.config.js sets no other
UNIT_JOB = re.compile(r"\((pytest|vitest) \d+/\d+\)")

ANSI = re.compile(r"\x1b\[[0-9;]*m")
STAMP = re.compile(r"^\S+Z ")
PYTEST_LINE = re.compile(r"^(\d+\.\d+)s call +(tests/\S+?\.py)::(\w+)")
VITEST_FILE = re.compile(r"^\s*[✓❯] (\S+\.test\.\w+) \(")
VITEST_TEST = re.compile(r"^\s+[✓×] (.+?)\s+(\d+) ?ms$")
OWN_LIMIT = {
    "pytest": re.compile(r"mark\.timeout\((\d+)"),
    "vitest": re.compile(r"\}, *(\d[\d_]*)\)|(?i:timeout)\w* *[:=] *(\d[\d_]*)"),
}


def durations(log: str) -> dict[tuple[str, str, str], float]:
    """{(kind, file, test): seconds}, the slowest case of each test."""
    out: dict[tuple[str, str, str], float] = {}
    current = None

    def keep(kind, file, test, seconds):
        key = (kind, file, test)
        out[key] = max(seconds, out.get(key, 0.0))

    for raw in log.splitlines():
        line = STAMP.sub("", ANSI.sub("", raw)).rstrip()
        if m := PYTEST_LINE.match(line):
            keep("pytest", m[2], m[3], float(m[1]))
        elif m := VITEST_FILE.match(line):
            current = m[1]
        elif current and (m := VITEST_TEST.match(line)):
            keep("vitest", current, m[1], int(m[2]) / 1000)
    return out


def limit_of(kind: str, source: str) -> float:
    """The file's limit: the longest one written in it, or the suite's own."""
    default = PYTEST_LIMIT if kind == "pytest" else VITEST_LIMIT
    found = [
        float(next(filter(None, m.groups())).replace("_", ""))
        for m in OWN_LIMIT[kind].finditer(source)
    ]
    if kind == "vitest":
        found = [ms / 1000 for ms in found]
    return max([default, *found])


def source_of(kind: str, file: str) -> str | None:
    path = ROOT / ("frontend" if kind == "vitest" else ".") / file
    return path.read_text(encoding="utf-8") if path.is_file() else None


def close_to_limit(runs: list[dict], read=source_of) -> list[dict]:
    """Entries for the tests whose usual time (the median) is over SHARE."""
    seen: dict[tuple[str, str, str], list[float]] = defaultdict(list)
    for run in runs:
        for key, seconds in run.items():
            seen[key].append(seconds)
    found = []
    for (kind, file, test), times in seen.items():
        if len(times) < MIN_RUNS:
            continue
        source = read(kind, file)
        if source is None:  # deleted or renamed since
            continue
        limit = limit_of(kind, source)
        if median(times) <= limit * SHARE:
            continue
        found.append(
            {
                # A short key: it must fit whole in the card's title, which finds it.
                "key": f"{Path(file).name}: {test[:120]}".strip(),
                "file": file,
                "title": test,
                "kind": f"slow-{kind}",
                "share": round(median(times) / limit, 2),
                "error": f"usual {median(times):.1f}s, longest {max(times):.1f}s, "
                f"limit {limit:g}s, {len(times)} runs",
            }
        )
    return sorted(found, key=lambda e: -e["share"])


def gh(path: str) -> str:
    done = subprocess.run(
        ["gh", "api", path], capture_output=True, encoding="utf-8", errors="replace"
    )
    if done.returncode:
        raise RuntimeError(f"gh api {path}: {done.stderr.strip()[:300]}")
    return done.stdout


def read_run(repo: str, run_id: int) -> dict:
    jobs = json.loads(gh(f"repos/{repo}/actions/runs/{run_id}/jobs?per_page=100"))
    out: dict = {}
    for job in jobs["jobs"]:
        if UNIT_JOB.search(job["name"]) and job["conclusion"] in ("success", "failure"):
            for key, seconds in durations(
                gh(f"repos/{repo}/actions/jobs/{job['id']}/logs")
            ).items():
                out[key] = max(seconds, out.get(key, 0.0))
    return out


def last_runs(repo: str) -> list[dict]:
    """The newest runs that held unit tests; a docs-only run has none."""
    listed = json.loads(
        gh(
            f"repos/{repo}/actions/workflows/pr-checks.yml/runs"
            "?per_page=100&status=completed"
        )
    )["workflow_runs"]
    ids = [r["id"] for r in listed if r["conclusion"] in ("success", "failure")]
    runs: list[dict] = []
    with ThreadPoolExecutor(8) as pool:
        for start in range(0, len(ids), RUNS):
            batch = pool.map(lambda i: read_run(repo, i), ids[start : start + RUNS])
            runs += [r for r in batch if r]
            if len(runs) >= RUNS:
                break
    return runs[:RUNS]


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    runs = last_runs(
        os.environ.get("GITHUB_REPOSITORY") or "levismadar80-ship-it/FoodMamkor"
    )
    if len(runs) < MIN_RUNS:
        # Silence here would look like «no slow tests».
        print(f"::error::only {len(runs)} CI runs with test times could be read")
        return 1
    found = close_to_limit(runs)
    print(
        f"{len(runs)} runs read, {len(found)} tests usually over {SHARE:.0%} of their limit"
    )
    for e in found:
        print(f"  {e['share']:.0%}  {e['key']}  ({e['error']})")
    Path(argv[0]).write_text(
        json.dumps(found[:MOST], ensure_ascii=False, indent=1), encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
