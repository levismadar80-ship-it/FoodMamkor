"""The reviewer eval's script passes its own self-test.

It builds its briefs out of testing.md and the review commands, so a renamed
paragraph there would break it, and nobody runs it on an ordinary day.
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_self_test_passes():
    r = subprocess.run(
        [sys.executable, "-I", str(ROOT / "scripts/evals/reviewer_eval.py"), "--self-test"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert r.returncode == 0, r.stdout + r.stderr
    assert "[XX]" not in r.stdout
