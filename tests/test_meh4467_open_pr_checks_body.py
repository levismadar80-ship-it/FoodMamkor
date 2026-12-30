"""MEH-4467 — open-pr.sh opens nothing when a guard refuses the PR body.

The real script runs in a small repo with its own origin. `gh` and
`check-body.sh` are stand-ins: the first writes down its calls, the second
answers what the test asks.
"""

import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
FAILED = "PASS skills-line-guard\nFAIL fix-proof-guard\n    say how it was proved\nPASS text-map-guard\n"


def _script(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"#!/usr/bin/env bash\n{text}\n")
    path.chmod(0o755)


@pytest.fixture
def open_pr(tmp_path):
    """Run open-pr.sh with check-body.sh answering `report` and `code`."""
    repo, origin = tmp_path / "repo", tmp_path / "origin.git"
    calls = tmp_path / "calls"
    calls.touch()
    env = os.environ | {
        "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}",
        "GIT_CONFIG_GLOBAL": os.devnull,
    }

    def git(*args):
        subprocess.run(["git", *args], cwd=repo, env=env, check=True, capture_output=True)

    repo.mkdir()
    subprocess.run(["git", "init", "-q", "--bare", str(origin)], check=True)
    git("init", "-q", "-b", "feature/meh-1-x")
    git("remote", "add", "origin", str(origin))
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "x")
    git("push", "-q", "origin", "feature/meh-1-x")
    (repo / "body.md").write_text("a body\n")
    _script(repo / "scripts/pr/open-pr.sh", (ROOT / "scripts/pr/open-pr.sh").read_text())
    _script(
        tmp_path / "bin/gh",
        f'echo "gh $*" >> {calls}\n'
        'case "$*" in *--jq\\ .number*) echo 7 ;; *state=open*) echo "null null" ;; esac',
    )

    def run(report: str, code: int, *more: str):
        (tmp_path / "report").write_text(report)
        _script(
            repo / "scripts/pr/check-body.sh",
            f'echo "check $*" >> {calls}\ncat {tmp_path / "report"}\nexit {code}',
        )
        done = subprocess.run(
            ["bash", "scripts/pr/open-pr.sh", "--title", "fix: x", "--body-file", "body.md"]
            + ["--label", "one", "--label", "two", *more],
            cwd=repo, env=env, capture_output=True, text=True, check=False,
        )  # fmt: skip
        return done, calls.read_text()

    return run


def test_a_refused_body_opens_nothing_and_says_why(open_pr):
    done, calls = open_pr(FAILED, 1)
    assert done.returncode == 1
    assert "FAIL fix-proof-guard\n    say how it was proved" in done.stderr
    assert "PASS" not in done.stderr
    assert "draft=true" not in calls


def test_a_check_that_could_not_run_opens_nothing(open_pr):
    done, calls = open_pr("cannot verify the current origin/staging; no guards ran\n", 3)
    assert done.returncode == 1
    assert "no guards ran" in done.stderr
    assert "draft=true" not in calls


def test_a_good_body_is_checked_with_its_title_and_labels_and_then_opened(open_pr):
    done, calls = open_pr("PASS fix-proof-guard\n", 0)
    assert done.returncode == 0, done.stderr
    assert "check body.md --title fix: x --labels one,two" in calls
    assert calls.index("check ") < calls.index("draft=true")
    assert "ready_for_review" in calls


def test_a_pr_into_another_base_is_opened_and_says_it_was_not_checked(open_pr):
    done, calls = open_pr(FAILED, 1, "--base", "feature/meh-2-below")
    assert done.returncode == 0, done.stderr
    assert "check body.md" not in calls
    assert "-f base=feature/meh-2-below" in calls
    assert "NOT checked" in done.stderr and "feature/meh-2-below" in done.stderr
