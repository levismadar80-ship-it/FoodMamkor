"""scripts/pr/open-pr.sh opens no new PR while 30 are open (MEH-4467).

Runs the real script against a stand-in for `gh` that answers from a file and
keeps the body it was sent, so a refusal is proven by the PR that was not
created, not by the message.
"""

import json
import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "pr" / "open-pr.sh"
BRANCH = "feature/meh-1-x"

GH = """#!/usr/bin/env bash
for a in "$@"; do case "$a" in body=@*) cp "${a#body=@}" "$STUB/body" ;; esac; done
case "$*" in
  *"&head="*) jq -r "${@: -1}" <<<"[]" ;;
  *"&base=staging"*) jq -r "${@: -1}" "$STUB/open.json" ;;
  *title=*) echo 77 ;;
esac
"""


@pytest.fixture
def run(tmp_path):
    stub = tmp_path / "bin"
    stub.mkdir()
    (stub / "gh").write_text(GH)
    (stub / "gh").chmod(0o755)
    origin, repo = tmp_path / "origin.git", tmp_path / "repo"
    git = ["git", "-c", "user.name=t", "-c", "user.email=t@example.com"]
    subprocess.run([*git, "init", "-q", "--bare", str(origin)], check=True)
    subprocess.run([*git, "init", "-q", "-b", BRANCH, str(repo)], check=True)
    for args in (
        ["commit", "-q", "--allow-empty", "-m", "x"],
        ["remote", "add", "origin", str(origin)],
        ["push", "-q", "origin", BRANCH],
    ):
        subprocess.run([*git, *args], cwd=repo, check=True)
    (repo / "body.md").write_text("What it does.")

    def go(people, *args, bots=0):
        rows = [{"user": {"type": "User"}}] * people
        rows += [{"user": {"type": "Bot"}}] * bots
        (stub / "open.json").write_text(json.dumps(rows))
        path = f"{stub}:{os.environ['PATH']}"
        done = subprocess.run(
            ["bash", str(SCRIPT), "--title", "t", "--body-file", "body.md", *args],
            cwd=repo,
            env={**os.environ, "PATH": path, "STUB": str(stub)},
            capture_output=True,
            text=True,
        )
        body = stub / "body"
        return done, body.read_text() if body.exists() else None

    return go


def test_at_the_limit_nothing_is_opened(run):
    done, body = run(30)
    assert (done.returncode, body) == (1, None)
    assert "the limit is 30" in done.stderr


@pytest.mark.parametrize("people, bots", [(0, 0), (29, 0), (29, 40)])
def test_below_the_limit_it_opens_and_the_bots_do_not_count(run, people, bots):
    done, body = run(people, bots=bots)
    assert (done.returncode, body) == (0, "What it does."), done.stderr


def test_one_that_cannot_wait_opens_with_its_reason_in_the_body(run):
    done, body = run(100, "--over-limit", "sign-in is down on the live site")
    assert done.returncode == 0, done.stderr
    assert body.startswith("What it does.")
    assert "Over the limit of 30 open PRs: sign-in is down on the live site" in body


def test_an_empty_reason_is_no_reason(run):
    done, body = run(100, "--over-limit", "")
    assert done.returncode != 0 and body is None


def test_a_fix_for_a_red_staging_opens_by_itself(run):
    done, body = run(100, "--label", "fixes-staging-red")
    assert (done.returncode, body) == (0, "What it does."), done.stderr


def test_a_pr_into_another_base_is_not_counted(run):
    done, body = run(100, "--base", "main")
    assert (done.returncode, body) == (0, "What it does."), done.stderr
