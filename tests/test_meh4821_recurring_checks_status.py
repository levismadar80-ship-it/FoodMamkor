"""scripts/ops/recurring_checks_status.py: a check's state comes from its last run."""

import datetime as dt
import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "status", ROOT / "scripts/ops/recurring_checks_status.py"
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

TODAY = dt.date(2027, 1, 10)
OLD = {"w.yml": {"state": "active", "created_at": "2026-01-01T00:00:00Z"}}
WEEKLY = mod.Target("w.yml", "schedule", "Weekly job", 8)


def github(runs, jobs):
    """A GitHub that has these runs, newest first, and these jobs per run id."""

    def get(path):
        if "/jobs" in path:
            return {"jobs": jobs[int(path.split("/runs/")[1].split("/")[0])]}
        return {"workflow_runs": runs, "total_count": len(runs)}

    return get


def run(n, day, conclusion="success"):
    return {"id": n, "created_at": f"{day}T05:00:00Z", "conclusion": conclusion, "html_url": f"u/{n}"}


def job(conclusion, name="Weekly job"):
    return {"name": name, "conclusion": conclusion}


@pytest.mark.parametrize(
    ("runs", "jobs", "kind"),
    [
        ([run(1, "2027-01-08")], {1: [job("success")]}, "ok"),
        # The workflow is red because of another job: this check passed.
        ([run(1, "2027-01-08", "failure")], {1: [job("success"), job("failure", "Other")]}, "ok"),
        ([run(1, "2027-01-08", "failure")], {1: [job("failure")]}, "failed"),
        # A newer green run that skipped the job does not hide that it is late.
        ([run(2, "2027-01-09"), run(1, "2026-12-30")], {2: [job("skipped")], 1: [job("success")]}, "late"),
        ([run(1, "2027-01-08")], {1: [job("skipped")]}, "never"),
        # No run of the window knows the job: it was added since.
        ([run(1, "2027-01-08")], {1: [job("success", "Other")]}, "new"),
    ],
)
def test_kind_of_last_run(runs, jobs, kind):
    assert mod.state(WEEKLY, OLD, TODAY, github(runs, jobs))[0] == kind


def test_disabled_workflow_and_unreadable_github_are_not_ok():
    def broken(path):
        raise RuntimeError("HTTP 500")

    off = {"w.yml": {**OLD["w.yml"], "state": "disabled_inactivity"}}
    assert mod.state(WEEKLY, off, TODAY, broken)[0] == "off"
    assert mod.state(WEEKLY, {}, TODAY, broken)[0] == "off"
    assert mod.state(WEEKLY, OLD, TODAY, broken)[0] == "unread"


def test_young_workflow_was_not_due_yet():
    young = {"w.yml": {"state": "active", "created_at": "2027-01-05T00:00:00Z"}}
    got = mod.state(WEEKLY, young, TODAY, github([run(1, "2027-01-08")], {1: [job("skipped")]}))
    assert got[0] == "new"


def test_target_reads_the_job_name_and_its_own_cron():
    row = mod.Row(1, "x", "`recurring-checks.yml` (job quarterly)", mod.FROM_RUN)
    got = mod.target(row, ROOT / ".github/workflows")
    assert got == mod.Target("recurring-checks.yml", "schedule", "Quarterly reminder", 94)


@pytest.mark.parametrize(
    ("cron", "days"),
    [("*/30 * * * *", 1), ("40 4 * * 1", 7), ("23 6 1 * *", 31), ("23 7 2 1,4,7,10 *", 93)],
)
def test_days_between(cron, days):
    assert mod.days_between(cron) == days


def test_reader_goes_past_the_first_page_and_asks_once():
    asked = []

    def get(path):
        asked.append(path)
        start = 100 if "&page=2" in path else 0
        return {"workflow_runs": [{"id": i} for i in range(start, start + 100)][: 130 - start], "total_count": 130}

    read = mod.reader(lambda: "2027-01-01", get)
    for _ in range(2):
        assert len(read("a/runs?per_page=30")["workflow_runs"]) == 130
    assert len(asked) == 2
