#!/usr/bin/env python3
"""
Module:   slow_tests
Purpose:  Find tests that are getting close to their time limit, before one of
          them times out. Reads how long each test took in the last CI runs and
          writes the worst ones as entries for scripts/ci/flaky-to-linear.mjs,
          which opens one Linear card per test. Does the same for a whole CI
          job against its `timeout-minutes`, in every workflow, and for a
          scheduled workflow that GitHub has stopped running.
Touches:  reads GitHub Actions logs through `gh api`; writes one JSON file.
Does NOT: fail a PR, or judge by one run: the same test took 22 s and 44 s on
          the same night (30/12/2026), only because of the runner.
Related:  .github/workflows/recurring-checks.yml, job slow_tests (weekly);
          .github/workflows/pr-checks.yml (`--durations=15`, `--timeout=60`).
History:  MEH-4467 (creation, Sapir 31/12/2026): a test grew from 16 s to 60 s
          in four weeks. Every run printed it, and nobody read the log. The
          same evening the blocking iPhone job was found at 29 of 30 minutes.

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
from datetime import datetime, timezone
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[2]
RUNS = 10  # runs read each week
MIN_RUNS = 3  # fewer than this says nothing about a test
SHARE = 0.5  # of its limit
JOB_SHARE = 0.65  # a whole job varies less than one test, so it may come closer
JOB_RUNS = 8  # per workflow
# Most runs of these two skip some of their jobs: on 31/12 the newest 8 of
# e2e.yml held no iPhone job at all, and 12 of the newest 40 did.
JOB_RUNS_OF = {"e2e.yml": 40, "pr-checks.yml": 24}
MOST = 5  # cards a week of each sort, the closest to their limit first
PYTEST_LIMIT = 60.0  # pr-checks.yml --timeout
VITEST_LIMIT = 5.0  # vitest's own default; vitest.config.js sets no other
UNIT_JOB = re.compile(r"\((pytest|vitest) \d+/\d+\)")

ANSI = re.compile(r"\x1b\[[0-9;]*m")
STAMP = re.compile(r"^\S+Z ")
PYTEST_LINE = re.compile(r"^(\d+\.\d+)s call +(tests/\S+?\.py)::((?:\w+::)*\w+)")
VITEST_FILE = re.compile(r"^\s*[✓❯] (\S+\.test\.\w+) \(")
VITEST_TEST = re.compile(r"^\s+[✓×] (.+?)\s+(\d+) ?ms$")
PYTEST_OWN = re.compile(r"mark\.timeout\((\d+)")
# The end of a test («}, 60_000);», «}, WALK_MS);»), its options, or the file's
# own setting. Any other `timeout` in the file is about something else.
VITEST_OWN = re.compile(
    r"^ *\}, *(\w+)\);?(?: *//.*)?$"
    r"|^ *(?:it|test|describe)\b.*\{ *timeout: *(\w+)"
    r"|\btestTimeout: *(\w+)",
    re.M,
)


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
    if kind == "pytest":
        return max([PYTEST_LIMIT, *map(float, PYTEST_OWN.findall(source))])
    found = [VITEST_LIMIT]
    for m in VITEST_OWN.finditer(source):
        value = next(filter(None, m.groups()))
        if not value[0].isdigit():  # a named limit
            named = re.search(rf"\b{value} *= *(\d[\d_]*)", source)
            value = named[1] if named else "0"
        found.append(float(value.replace("_", "")) / 1000)
    return max(found)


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


def job_limits(workflow: str) -> list[tuple[str, re.Pattern[str], float]]:
    """(name as written, pattern of its real names, minutes) of each job."""
    out = []
    jobs = re.split(r"^jobs: *\n", workflow, maxsplit=1, flags=re.M)[-1]
    for block in re.split(r"^  (?=[\w-]+: *(?:#.*)?$)", jobs, flags=re.M)[1:]:
        # The job's own keys sit at the first indent under its id (one job of
        # e2e.yml uses six spaces); a step's timeout sits deeper.
        indent = re.search(r"^( +)[\w-]+:", block, re.M)
        own = indent[1] if indent else "    "
        line = re.search(rf"^{own}timeout-minutes: *(.+)$", block, re.M)
        if not line:
            continue
        # «${{ x && 20 || 30 }}»: the longest of its values.
        written = line[1].split(" #")[0]
        values = re.findall(r"(?:^|&&|\|\|) *(\d+)", written)
        if not values:
            continue
        named = re.search(rf"^{own}name: *(.+?) *(?: #.*)?$", block, re.M)
        name = named[1].strip("\"'") if named else block.split(":", 1)[0]
        parts = re.split(r"\$\{\{.*?\}\}", name)
        # A matrix job with no expression in its name gets « (1, x)» from GitHub.
        real = re.compile(".*?".join(map(re.escape, parts)) + r"(?: \(.*\))?")
        out.append(
            (" ".join("*".join(parts).split()), real, float(max(map(int, values))))
        )
    return out


def jobs_close_to_limit(workflow: str, text: str, runs: list[list[dict]]) -> list[dict]:
    """Entries for the jobs whose usual time is over JOB_SHARE of their limit.

    `runs`: the jobs of each run as GitHub lists them. The shards of one job
    count once a run, by the slowest. A job GitHub cut at the limit counts; one
    a newer push cancelled earlier does not.
    """
    found = []
    for name, real, limit in job_limits(text):
        times = []
        for jobs in runs:
            took = [
                minutes_of(j)
                for j in jobs
                if real.fullmatch(j["name"])
                and (
                    j["conclusion"] in ("success", "failure", "timed_out")
                    or (j["conclusion"] == "cancelled" and minutes_of(j) >= limit)
                )
            ]
            if took:
                times.append(max(took))
        if len(times) < MIN_RUNS or median(times) <= limit * JOB_SHARE:
            continue
        found.append(
            {
                "key": f"{workflow}: {name}"[:150].strip(),
                "file": f".github/workflows/{workflow}",
                "title": name,
                "kind": "slow-job",
                "share": round(median(times) / limit, 2),
                "error": f"usual {median(times):.0f} min, longest {max(times):.0f} min, "
                f"limit {limit:g} min, {len(times)} runs",
            }
        )
    return sorted(found, key=lambda e: -e["share"])


def minutes_of(job: dict) -> float:
    if not job.get("started_at") or not job.get("completed_at"):
        return 0.0
    start, end = (
        datetime.fromisoformat(job[k].replace("Z", "+00:00"))
        for k in ("started_at", "completed_at")
    )
    return (end - start).total_seconds() / 60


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


def days_allowed(cron: str) -> int:
    """How long a schedule may be silent. GitHub delays and skips single runs."""
    _, _, day, month, weekday = cron.split()
    if month != "*":
        return 100  # quarterly
    if day != "*":
        return 35
    return 9 if weekday != "*" else 3


def missed_schedules(repo: str, now: datetime) -> list[dict]:
    """Workflows whose newest scheduled run is older than their cron allows.

    A run that never started fails nothing, so scheduled-failure-alert.yml
    cannot see it. Several crons in one file: the most frequent one speaks.
    """
    found = []
    states = {
        w["path"]: w["state"]
        for w in json.loads(gh(f"repos/{repo}/actions/workflows?per_page=100"))[
            "workflows"
        ]
    }
    for path in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
        text = path.read_text(encoding="utf-8")
        crons = re.findall(r"^ *- cron: *[\"']([^\"']+)[\"']", text, re.M)
        file = f".github/workflows/{path.name}"
        # Not there yet, or turned off by a person: not a missed run.
        if not crons or states.get(file) in (None, "disabled_manually"):
            continue
        runs = json.loads(
            gh(
                f"repos/{repo}/actions/workflows/{path.name}/runs?event=schedule&per_page=1"
            )
        )["workflow_runs"]
        if not runs:  # new: it has never been due
            continue
        last = datetime.fromisoformat(runs[0]["created_at"].replace("Z", "+00:00"))
        days, allowed = (now - last).days, min(map(days_allowed, crons))
        if days > allowed:
            found.append(
                {
                    "key": path.name,
                    "file": file,
                    "title": path.name,
                    "kind": "missed-schedule",
                    "error": f"last scheduled run {last:%d/%m/%Y}, {days} days ago, "
                    f"at most {allowed} expected",
                }
            )
    return found


def slow_jobs(repo: str) -> list[dict]:
    """Every workflow of the checkout, by its newest finished runs."""

    def one(path: Path) -> list[dict]:
        listed = json.loads(
            gh(
                f"repos/{repo}/actions/workflows/{path.name}/runs"
                "?per_page=100&status=completed"
            )
        )["workflow_runs"]
        # «cancelled» too: that is how a run ends when a job hit its limit.
        ids = [
            r["id"]
            for r in listed
            if r["conclusion"] in ("success", "failure", "cancelled")
        ]
        runs = [
            json.loads(gh(f"repos/{repo}/actions/runs/{i}/jobs?per_page=100"))["jobs"]
            for i in ids[: JOB_RUNS_OF.get(path.name, JOB_RUNS)]
        ]
        return jobs_close_to_limit(path.name, path.read_text(encoding="utf-8"), runs)

    paths = sorted((ROOT / ".github" / "workflows").glob("*.yml"))
    with ThreadPoolExecutor(8) as pool:
        found = [e for entries in pool.map(one, paths) for e in entries]
    return sorted(found, key=lambda e: -e["share"])


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    repo = os.environ.get("GITHUB_REPOSITORY") or "levismadar80-ship-it/FoodMamkor"
    runs = last_runs(repo)
    if len(runs) < MIN_RUNS:
        # Silence here would look like «no slow tests».
        print(f"::error::only {len(runs)} CI runs with test times could be read")
        return 1
    found = close_to_limit(runs)
    print(
        f"{len(runs)} runs read, {len(found)} tests usually over {SHARE:.0%} of their limit"
    )
    jobs = slow_jobs(repo)
    print(f"{len(jobs)} CI jobs usually over {JOB_SHARE:.0%} of their limit")
    missed = missed_schedules(repo, datetime.now(timezone.utc))
    print(f"{len(missed)} scheduled workflows stopped running")
    for e in missed:
        print(f"  {e['key']}  ({e['error']})")
    for e in found + jobs:
        print(f"  {e['share']:.0%}  {e['key']}  ({e['error']})")
    Path(argv[0]).write_text(
        json.dumps(found[:MOST] + jobs[:MOST] + missed, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
