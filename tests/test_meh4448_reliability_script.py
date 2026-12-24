"""scripts/release/reliability.py (MEH-4448): the limits that decide a rollback.

The cases, real releases among them, live in the script's own --self-test; this
runs it in CI and pins the exit codes a caller reads.
"""

import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "release" / "reliability.py"


def run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False)


def test_self_test_passes():
    done = run("--self-test")
    assert done.returncode == 0, done.stdout + done.stderr


@pytest.mark.parametrize(
    ("args", "verdict", "code"),
    [
        (("after", "--before", "35760,null,10", "--after", "1920,50,130"), "ROLL BACK", 1),
        (("after", "--before", "40983,0,20", "--after", "5190,null,null"), "KEEP", 0),
        (("after", "--before", "35760,0,10", "--after", "400,0,0"), "NOT ENOUGH DATA", 4),
        (("budget", "--last28", "508260,960,4500"), "LOW", 3),
        (("budget", "--last28", "1000,5,0"), "SPENT", 1),
        (("vitals", "--last28", "2470,1806,2230,0.013,1310,120"), "MET", 0),
        (("vitals", "--last28", "390,1289,50,0.003,400,476"), "MISSED", 3),
        (("vitals", "--last28", "2470,1806,0,null,1310,120"), "NOT ENOUGH DATA", 4),
    ],
)
def test_verdict_and_exit_code(args, verdict, code):
    done = run(*args)
    assert done.stdout.startswith(f"{verdict}:"), done.stdout + done.stderr
    assert done.returncode == code


def test_a_release_that_matched_nothing_is_an_input_error():
    done = run("after", "--before", "35760,0,10", "--after", "null,null,null")
    assert done.returncode == 2
    assert "matched nothing" in done.stderr


def test_queries_name_both_releases():
    out = run("queries", "--new", "aaa111", "--old", "bbb222").stdout
    assert "release:aaa111" in out
    assert "release:bbb222" in out
