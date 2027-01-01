"""MEH-4467 — open-pr.sh opens nothing when a guard refuses the PR body or code.

The real script runs in a small repo with its own origin. `gh`,
`check-body.sh`, `run-all.sh` and `node` are stand-ins: they write down their
calls and answer what the test asks.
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
        subprocess.run(
            ["git", *args], cwd=repo, env=env, check=True, capture_output=True
        )

    repo.mkdir()
    subprocess.run(["git", "init", "-q", "--bare", str(origin)], check=True)
    git("init", "-q", "-b", "feature/meh-1-x")
    git("remote", "add", "origin", str(origin))
    git(
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "x",
    )
    git(
        "push",
        "-q",
        "origin",
        "feature/meh-1-x",
        "feature/meh-1-x:staging",
        "feature/meh-1-x:feature/meh-2-below",
    )
    git("fetch", "-q", "origin")
    (repo / "body.md").write_text("a body\n")
    _script(
        repo / "scripts/pr/open-pr.sh", (ROOT / "scripts/pr/open-pr.sh").read_text()
    )
    _script(
        tmp_path / "bin/gh",
        f'echo "gh $*" >> {calls}\n'
        'case "$*" in *--jq\\ .number*) echo 7 ;; *base=staging*) echo "0 0" ;; *state=open*) echo "null null" ;; esac',
    )

    def run(
        report: str,
        code: int,
        *more: str,
        guards: str = "",
        dead_code: str | None = None,
    ):
        """`guards` and `dead_code`: what the check prints when it fails; "" passes, None is no change in frontend/."""
        _script(
            repo / "scripts/checks/run-all.sh",
            f"echo '{guards}'; exit {1 if guards else 0}",
        )
        if dead_code is not None:
            (repo / "frontend/lib/generated").mkdir(parents=True)
            _script(repo / "frontend/node_modules/.bin/knip", "")
            _script(
                tmp_path / "bin/node",
                f"echo 'node '\"$*\" >> {calls}; echo '{dead_code}'; exit {1 if dead_code else 0}",
            )
            (repo / "frontend/a.js").write_text("1\n")
            git("add", "frontend/a.js")
            git(
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@example.com",
                "commit",
                "-q",
                "-m",
                "y",
            )
            git("push", "-q", "origin", "feature/meh-1-x")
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
    done, calls = open_pr(
        "cannot verify the current origin/staging; no guards ran\n", 3
    )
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


RED_GUARD = "───── FAIL: scripts/checks/x-guard.sh (exit 1) ─────\n  a.py:3 is wrong"


def test_a_red_guard_opens_nothing_and_names_the_line(open_pr):
    done, calls = open_pr("PASS all\n", 0, guards=RED_GUARD)
    assert done.returncode == 1
    assert "a.py:3 is wrong" in done.stderr
    assert "draft=true" not in calls


def test_new_dead_code_opens_nothing(open_pr):
    done, calls = open_pr("PASS all\n", 0, dead_code="NEW unused file lib/x.js")
    assert done.returncode == 1
    assert "FAIL dead code" in done.stderr and "lib/x.js" in done.stderr
    assert "draft=true" not in calls


def test_clean_dead_code_is_checked_and_the_pr_opened(open_pr):
    done, calls = open_pr("PASS all\n", 0, dead_code="")
    assert done.returncode == 0, done.stderr
    assert "checks/lint-ratchet.mjs" in calls and "draft=true" in calls


def test_a_change_outside_the_frontend_skips_the_dead_code_check(open_pr):
    done, calls = open_pr("PASS all\n", 0)
    assert done.returncode == 0, done.stderr
    assert "lint-ratchet" not in calls


def test_a_known_red_opens_the_pr_and_is_said(open_pr):
    known = ("--known-red", "x-guard: red on staging too")
    done, calls = open_pr("PASS all\n", 0, *known, guards=RED_GUARD)
    assert done.returncode == 0, done.stderr
    assert (
        "known red: x-guard: red on staging too" in done.stderr
        and "draft=true" in calls
    )


def test_a_refused_body_stays_refused_with_a_known_red(open_pr):
    done, calls = open_pr(
        FAILED, 1, "--known-red", "x-guard: red on staging too", guards=RED_GUARD
    )
    assert done.returncode == 1
    assert "draft=true" not in calls
