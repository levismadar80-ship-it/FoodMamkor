"""MEH-4467 — run-all.sh runs the guards together and still reports every one.

The real script runs in a small repo whose guards are stand-ins.
"""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
#: Each waits for a file that only the other writes, so one by one they give up.
MEET = 'touch "$0.here"; for _ in $(seq 100); do [ -e "{other}.here" ] && exit 0; sleep 0.1; done; exit 1'


@pytest.fixture
def run_all(tmp_path):
    """Run run-all.sh over `guards`, a name and a body each."""
    checks = tmp_path / "scripts/checks"
    checks.mkdir(parents=True)
    shutil.copy(ROOT / "scripts/checks/run-all.sh", checks)

    def run(guards: dict[str, str], jobs: int = 4) -> subprocess.CompletedProcess:
        for name, body in guards.items():
            path = checks / f"{name}.sh"
            path.write_text(f"#!/usr/bin/env bash\n{body}\n")
            path.chmod(0o755)
        env = {k: v for k, v in os.environ.items() if not k.startswith("GITHUB_")}
        return subprocess.run(
            ["bash", str(checks / "run-all.sh")],
            env=env | {"GUARD_JOBS": str(jobs)},
            capture_output=True,
            text=True,
            timeout=60,
        )

    return run


def _summary(out: str) -> list[str]:
    return [" ".join(line.split()[:2]) for line in out.split("Guard summary")[1].splitlines()[1:] if line.startswith("  ")]


def test_every_result_is_reported_in_the_order_of_the_list(run_all):
    done = run_all(
        {"a": "sleep 0.5; echo slow", "b": "echo broken here; exit 3", "c": "echo WARNING soon", "d": "exit 0"}
    )
    assert done.returncode == 1
    assert _summary(done.stdout) == ["PASS a", "FAIL b", "WARN c", "PASS d"]
    assert "broken here" in done.stdout and "WARNING soon" in done.stdout
    assert "slow" not in done.stdout
    assert "1 of 4 guard(s) failed" in done.stdout


def test_two_guards_run_at_the_same_time(run_all, tmp_path):
    checks = tmp_path / "scripts/checks"
    guards = {"a": MEET.format(other=checks / "b.sh"), "b": MEET.format(other=checks / "a.sh")}
    assert run_all(guards).returncode == 0


def test_a_guard_that_asks_to_be_alone_runs_after_the_others(run_all, tmp_path):
    running = tmp_path / "running"
    done = run_all(
        {
            "a": f"# run-alone: it rewrites a file\n[ ! -e {running} ] && [ -e {running}.done ]",
            "b": f"touch {running}; sleep 0.5; mv {running} {running}.done",
        }
    )
    assert done.returncode == 0, done.stdout


def test_a_guard_that_never_ended_is_a_failure(run_all):
    done = run_all({"a": "kill -9 $PPID", "b": "sleep 1"})
    assert done.returncode == 1
    assert _summary(done.stdout) == ["FAIL a", "PASS b"]
    assert "no result" in done.stdout


def test_fetches_wait_for_each_other(run_all, tmp_path):
    fake = tmp_path / "bin/git"
    fake.parent.mkdir()
    # A second fetch that starts inside the first finds the folder and says so.
    fake.write_text(f"#!/usr/bin/env bash\nmkdir {tmp_path}/busy || exit 9\nsleep 0.3\nrmdir {tmp_path}/busy\n")
    fake.chmod(0o755)
    guard = f'export PATH="{fake.parent}:$PATH"; git fetch origin'
    done = run_all({name: guard for name in "abc"})
    assert done.returncode == 0, done.stdout
