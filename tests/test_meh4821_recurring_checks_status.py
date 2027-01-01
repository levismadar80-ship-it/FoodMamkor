"""scripts/ops/recurring_checks_status.py: a check's state comes from its last run."""

import datetime as dt
import importlib.util
import subprocess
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


NOW = dt.datetime(2027, 1, 10, 12, 0, tzinfo=dt.timezone.utc)


def status_page(last_run):
    """The page as the Worker itself writes it, so a change there is seen here."""
    worker = (ROOT / "infra/cloudflare/uptime-probe/worker.js").as_uri()
    history = '[{"name": "home", "start": "2027-01-10T11:50:00Z", "end": "2027-01-10T11:58:00Z"}]'
    status = f'{{"at": "{last_run}", "first": "2026-12-01T00:00:00Z", "parts": {{}}, "history": {history}}}' if last_run else "null"
    code = f'import {{ statusHtml }} from "{worker}"; console.log(statusHtml({status}, "he", new Date("2027-01-10T12:00:00Z")))'
    done = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, check=True)
    return done.stdout


@pytest.mark.parametrize(
    ("last_run", "kind"),
    # The second has a newer hour further down, in the history: it is not the last run.
    [("2027-01-10T11:45:00Z", "ok"), ("2027-01-10T10:00:00Z", "late"), (None, "unread")],
)
def test_the_cloudflare_check_is_read_from_its_public_page(last_run, kind):
    html = status_page(last_run)
    assert mod.page_state(NOW, lambda: html)[0] == kind


def test_a_page_that_does_not_answer_is_not_ok():
    def broken():
        raise OSError("timed out")

    assert mod.page_state(NOW, broken)[0] == "unread"


def test_only_the_check_with_a_page_may_say_so():
    head = "| a | b | c | d | מצב | e |\n|---|---|---|---|---|---|\n"
    row = "| {} | b | {} | x | לפי עמוד המצב | e |\n"
    text = head + row.format("probe", "`infra/cloudflare/uptime-probe/` (Worker)") + row.format("other", "Sentry")
    assert [t.split(",")[1].split(":")[0].strip() for t in mod.typed_states(text, ROOT / ".github/workflows")] == ["other"]
