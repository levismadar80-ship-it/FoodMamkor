"""scripts/ops/slow_tests.py: which tests are close to their time limit (MEH-4467).

The log lines below are copied from real runs of pr-checks.yml (30/12/2026).
"""

import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "ops" / "slow_tests.py"
spec = importlib.util.spec_from_file_location("slow_tests", SCRIPT)
slow_tests = importlib.util.module_from_spec(spec)
spec.loader.exec_module(slow_tests)

AT = "2026-12-30T23:49:36.4046522Z "
LOG = "\n".join(
    AT + line
    for line in (
        "============================= slowest 15 durations =============================",
        "44.27s call     tests/test_meh2952_send_layer.py::test_inventory_every_wrapper_call_passes_the_flag",
        "9.93s call     tests/test_order_sequences.py::test_any_sequence_keeps_every_promise[busy]",
        "16.58s call     tests/test_order_sequences.py::test_any_sequence_keeps_every_promise[late and edited]",
        "12.00s setup    tests/test_order_sequences.py::test_setup_is_not_a_call",
        "\x1b[32m ✓\x1b[39m __tests__/PrehydrationInputReplay.test.jsx (62 tests) \x1b[33m5423ms\x1b[39m",
        "     \x1b[33m✓\x1b[39m control: without the replay, React state misses text typed before hydration \x1b[33m 4769\x1b[2mms\x1b[22m\x1b[39m",
        " ✓ __tests__/DietLandingPage.test.jsx (39 tests) 949ms",
        "     ✓ covers exactly the five diet slugs, in the locked MEH-1438 chip order  752ms",
    )
)
SEND = (
    "pytest",
    "tests/test_meh2952_send_layer.py",
    "test_inventory_every_wrapper_call_passes_the_flag",
)


def test_both_suites_are_read_from_a_log():
    assert slow_tests.durations(LOG) == {
        SEND: 44.27,
        (
            "pytest",
            "tests/test_order_sequences.py",
            "test_any_sequence_keeps_every_promise",
        ): 16.58,
        (
            "vitest",
            "__tests__/PrehydrationInputReplay.test.jsx",
            "control: without the replay, React state misses text typed before hydration",
        ): 4.769,
        (
            "vitest",
            "__tests__/DietLandingPage.test.jsx",
            "covers exactly the five diet slugs, in the locked MEH-1438 chip order",
        ): 0.752,
    }


@pytest.mark.parametrize(
    ("times", "found"),
    [
        ([31, 44, 40], True),
        ([22, 59, 25], False),  # one slow runner is not a slow test
        ([59, 59], False),  # too few runs to say
        ([30, 30, 30], False),  # half is not over half
    ],
)
def test_the_usual_time_decides_and_not_one_run(times, found):
    runs = [{SEND: float(t)} for t in times]
    got = slow_tests.close_to_limit(runs, read=lambda *_: "")
    assert [e["file"] for e in got] == ([SEND[1]] if found else [])


def test_a_test_with_a_limit_of_its_own_is_held_to_that_one():
    runs = [{SEND: 50.0}] * 3
    own = "@pytest.mark.timeout(120)\ndef test_x(): ..."
    assert slow_tests.close_to_limit(runs, read=lambda *_: own) == []
    assert slow_tests.limit_of("vitest", "}, 60_000); // walks every file") == 60
    assert slow_tests.limit_of("vitest", "it('x', { timeout: 20000 }, f)") == 20
    named = "const WALK_MS = 30_000;\nit('x', () => {\n  }, WALK_MS);"
    assert slow_tests.limit_of("vitest", named) == 30
    # A timeout of something else is not the test's own (all three are real).
    for other in (
        "getDeviceFix({ timeout: 8000, enableHighAccuracy: true });",
        "    { timeout: 45_000, headers: HEADERS },",
        "const CHILD_TIMEOUT_MS = 30_000;",
    ):
        assert slow_tests.limit_of("vitest", other) == 5
    assert slow_tests.limit_of("vitest", "setTimeout(() => {}, 50)") == 5


def test_a_method_of_a_test_class_is_named_whole():
    line = "31.00s call     tests/test_a.py::TestFoo::test_bar[x]"
    assert list(slow_tests.durations(AT + line)) == [
        ("pytest", "tests/test_a.py", "TestFoo::test_bar")
    ]


def test_a_deleted_test_gets_no_card():
    assert slow_tests.close_to_limit([{SEND: 50.0}] * 3, read=lambda *_: None) == []


WORKFLOW = """on: push
jobs:
  filter:
    name: Which files changed
    runs-on: ubuntu-latest
  core:
    name: Browser (core — blocking) ${{ matrix.shard }}/${{ x && 1 || 2 }}
    timeout-minutes: 30
  plain:
    timeout-minutes: 10
"""


def _job(name, minutes, conclusion="success"):
    return {
        "name": name,
        "conclusion": conclusion,
        "started_at": "2026-12-31T10:00:00Z",
        "completed_at": f"2026-12-31T10:{minutes:02d}:00Z",
    }


CORE = "Browser (core — blocking)"


@pytest.mark.parametrize(
    ("runs", "found"),
    [
        # The slowest shard of a run speaks for the job.
        ([[_job(f"{CORE} 1/2", 5), _job(f"{CORE} 2/2", 28)]] * 3, 1),
        ([[_job(f"{CORE} 1/2", 28)]] * 2, 0),  # too few runs
        ([[_job(f"{CORE} 1/2", 19)]] * 3, 0),  # 63%
        # Cut at the limit counts, cancelled by a newer push does not.
        ([[_job(f"{CORE} 1/2", 31, "cancelled")]] * 3, 1),
        ([[_job(f"{CORE} 1/2", 25, "cancelled")]] * 3, 0),
        ([[_job("Browser (shadow)", 29)]] * 3, 0),  # another job
    ],
)
def test_a_whole_job_close_to_its_limit_is_found(runs, found):
    got = slow_tests.jobs_close_to_limit("e2e.yml", WORKFLOW, runs)
    assert [e["key"] for e in got] == [f"e2e.yml: {CORE} */*"] * found


def test_a_job_with_no_name_and_a_matrix_is_found_by_its_id():
    runs = [[_job("plain (1, x)", 9)]] * 3
    [entry] = slow_tests.jobs_close_to_limit("e2e.yml", WORKFLOW, runs)
    assert entry["key"] == "e2e.yml: plain"
    assert entry["error"] == "usual 9 min, longest 9 min, limit 10 min, 3 runs"


def test_every_job_limit_in_the_workflows_is_read():
    yaml = pytest.importorskip("yaml")
    folder = SCRIPT.parents[2] / ".github" / "workflows"
    for path in folder.glob("*.yml"):
        text = path.read_text(encoding="utf-8")
        jobs = yaml.safe_load(text)["jobs"].values()
        written = [j["timeout-minutes"] for j in jobs if "timeout-minutes" in j]
        # The one computed limit: 20 on a PR, 30 at night.
        want = [30 if "20 || 30" in str(value) else value for value in written]
        got = [limit for _, _, limit in slow_tests.job_limits(text)]
        assert got == want, path.name


@pytest.mark.parametrize(
    ("cron", "days"),
    [
        ("*/30 * * * *", 3),
        ("23 0 * * *", 3),
        ("40 4 * * 1", 9),
        ("23 6 1 * *", 35),
        ("23 7 2 1,4,7,10 *", 100),
    ],
)
def test_how_long_a_schedule_may_be_silent(cron, days):
    assert slow_tests.days_allowed(cron) == days


@pytest.mark.parametrize(
    ("state", "last", "found"),
    [
        ("active", "2026-12-20T00:00:00Z", True),
        ("disabled_inactivity", "2026-12-20T00:00:00Z", True),
        ("active", "2026-12-30T00:00:00Z", False),
        ("active", None, False),  # new, never due
        ("disabled_manually", "2026-12-20T00:00:00Z", False),
    ],
)
def test_a_schedule_that_stopped_is_found(monkeypatch, tmp_path, state, last, found):
    folder = tmp_path / ".github" / "workflows"
    folder.mkdir(parents=True)
    # The daily cron speaks, and not the monthly one beside it.
    (folder / "daily.yml").write_text(
        'on:\n  schedule:\n    - cron: "0 6 * * *"\n    - cron: "0 6 1 * *"\n'
    )
    (folder / "on-push.yml").write_text("on: push\n")
    monkeypatch.setattr(slow_tests, "ROOT", tmp_path)

    def gh(path):
        if path.endswith("workflows?per_page=100"):
            listed = [{"path": ".github/workflows/daily.yml", "state": state}]
            return json.dumps({"workflows": listed})
        assert "/daily.yml/runs?event=schedule" in path
        return json.dumps({"workflow_runs": [{"created_at": last}] if last else []})

    monkeypatch.setattr(slow_tests, "gh", gh)
    now = datetime(2026, 12, 31, tzinfo=timezone.utc)
    got = slow_tests.missed_schedules("o/r", now)
    assert [e["key"] for e in got] == (["daily.yml"] if found else [])


def test_the_two_workflows_that_skip_jobs_are_read_further_back():
    # With 8 runs the iPhone job, at 29 of its 30 minutes, was not seen.
    assert slow_tests.JOB_RUNS_OF["e2e.yml"] >= 40


def _github(monkeypatch, runs, slow_jobs=()):
    monkeypatch.setattr(slow_tests, "missed_schedules", lambda repo, now: [])
    monkeypatch.setattr(slow_tests, "slow_jobs", lambda repo: list(slow_jobs))

    def gh(path):
        if "/workflows/" in path:
            ids = range(len(runs))
            return json.dumps(
                {"workflow_runs": [{"id": i, "conclusion": "success"} for i in ids]}
            )
        if path.endswith("/logs"):
            return runs[int(path.split("/")[-2])]
        run_id = int(path.split("/")[-2])
        names = ["Backend tests (pytest 2/3)", "Repo guards"]
        return json.dumps(
            {
                "jobs": [
                    {
                        "id": run_id if n == 0 else 999,
                        "name": name,
                        "conclusion": "success",
                    }
                    for n, name in enumerate(names)
                ]
            }
        )

    monkeypatch.setattr(slow_tests, "gh", gh)


def test_the_closest_ones_are_written_and_no_more_than_five(
    monkeypatch, tmp_path, capsys
):
    lines = "\n".join(
        f"{AT}{40 + n}.00s call     tests/test_reset_staging.py::test_{n}"
        for n in range(7)
    )
    _github(monkeypatch, [lines] * 4 + [""] * 3)
    out = tmp_path / "slow.json"

    assert slow_tests.main([str(out)]) == 0

    entries = json.loads(out.read_text(encoding="utf-8"))
    assert [e["title"] for e in entries] == [
        "test_6",
        "test_5",
        "test_4",
        "test_3",
        "test_2",
    ]
    assert entries[0]["key"] == "test_reset_staging.py: test_6"
    assert "4 runs read, 7 tests" in capsys.readouterr().out


def test_no_times_at_all_is_an_error_and_not_a_clean_week(
    monkeypatch, tmp_path, capsys
):
    _github(monkeypatch, [""] * 5)
    assert slow_tests.main([str(tmp_path / "slow.json")]) == 1
    assert "only 0 CI runs" in capsys.readouterr().out
