"""MEH-3816: the visual reviewer's two scripts pass their own self-tests.

They decide whether `Visual review` may go green, and nothing else in CI ran them.
"""
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("script", ["visual-review.py", "visual_review_api.py"])
def test_self_test_passes(script):
    r = subprocess.run(
        [sys.executable, "-I", str(ROOT / "scripts/ci" / script), "--self-test"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert r.returncode == 0, r.stdout + r.stderr
    assert "[ok]" in r.stdout
