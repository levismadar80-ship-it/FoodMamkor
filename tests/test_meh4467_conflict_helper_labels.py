"""A job that labels or comments on a PR holds the right that needs.

GitHub answers 403 to a label on a PR when the job holds only `issues: write`.
The conflict helper had that, so it never took a conflicting PR off the queue,
and asked for the same proposal again after every merge (MEH-4467).

And one PR the helper could not finish does not end the run for the next ones.
"""

import json
import os
import re
import subprocess
from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).parents[1] / ".github" / "workflows"
# A write to a PR's own labels or comments, by the number the job was given.
ON_A_PR = re.compile(
    r'gh api -X (?:POST|DELETE) "repos/\$REPO/issues/\$N/(?:labels|comments)'
)


def _jobs_writing_on_a_pr():
    for path in sorted(WORKFLOWS.glob("*.yml")):
        flow = yaml.safe_load(path.read_text(encoding="utf-8"))
        for name, job in flow["jobs"].items():
            if any(
                ON_A_PR.search(step.get("run", "")) for step in job.get("steps", [])
            ):
                yield (
                    f"{path.name}:{name}",
                    job.get("permissions", flow.get("permissions")),
                )


def test_jobs_that_label_a_pr_may_do_it():
    jobs = dict(_jobs_writing_on_a_pr())
    assert "sync-generated-conflicts.yml:propose" in jobs
    refused = [
        job for job, rights in jobs.items() if rights.get("pull-requests") != "write"
    ]
    assert refused == []


def _git(cwd, *args):
    who = ["-c", "user.name=t", "-c", "user.email=t@example.com"]
    subprocess.run(["git", *who, *args], cwd=cwd, check=True, capture_output=True)


def _merge_step():
    flow = yaml.safe_load(
        (WORKFLOWS / "sync-generated-conflicts.yml").read_text(encoding="utf-8")
    )
    return next(
        s["run"] for s in flow["jobs"]["sync"]["steps"] if s.get("id") == "merge"
    )


def test_a_pr_that_could_not_be_rebuilt_does_not_stop_the_next(tmp_path):
    """#8359 merged but was not rebuilt; the run died there and lost #8379 too."""
    work, temp = tmp_path / "work", tmp_path / "temp"
    (work / "scripts").mkdir(parents=True)
    (work / "backend").mkdir()
    temp.mkdir()
    _git(tmp_path, "init", "-q", "-b", "staging", str(work))
    # Stands in for merge-staging.sh: the real merge, then a rebuild that fails on one branch.
    (work / "scripts" / "merge-staging.sh").write_text(
        "git -c user.name=t -c user.email=t@example.com merge --no-edit origin/staging || exit 1\n"
        '[ "$(git branch --show-current)" != sync-1 ]\n'
    )
    (work / "a.txt").write_text("start\n")
    (work / "backend" / "keep").write_text("")
    _git(work, "add", ".")
    _git(work, "commit", "-qm", "start")
    for branch, name in [
        ("rebuild-fails", "one"),
        ("conflicts", "a"),
        ("fine", "three"),
    ]:
        _git(work, "checkout", "-qb", branch, "staging")
        (work / f"{name}.txt").write_text(f"{branch}\n")
        _git(work, "add", ".")
        _git(work, "commit", "-qm", branch)
        _git(work, "update-ref", f"refs/remotes/origin/{branch}", branch)
    _git(work, "checkout", "-q", "staging")
    (work / "a.txt").write_text("staging moved\n")
    _git(work, "commit", "-qam", "staging moved")
    _git(work, "update-ref", "refs/remotes/origin/staging", "staging")
    (temp / "prs.txt").write_text(
        "1 rebuild-fails false\n2 conflicts false\n3 fine false\n"
    )
    out, summary = temp / "out", temp / "summary"
    run = subprocess.run(
        ["bash", "-e", "-c", _merge_step()],
        cwd=work,
        capture_output=True,
        text=True,
        env={
            **os.environ,
            "RUNNER_TEMP": str(temp),
            "GITHUB_OUTPUT": str(out),
            "GITHUB_STEP_SUMMARY": str(summary),
            "UV_OFFLINE": "1",
        },
    )
    assert run.returncode == 0, run.stderr
    said = summary.read_text()
    assert "#1: merged, but a generated file could not be rebuilt" in said
    given = json.loads(re.search(r"^claude=(.*)$", out.read_text(), re.M).group(1))
    assert [pr["number"] for pr in given] == ["2"]
    assert (temp / "ready.txt").read_text() == "3 fine\n"
