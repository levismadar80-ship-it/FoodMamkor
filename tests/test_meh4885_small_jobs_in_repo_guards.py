"""
Module:   test_meh4885_small_jobs_in_repo_guards
Purpose:  the branch-name, qa-artifacts size and Linear-mention checks still
          say no now that they are steps of `Repo guards` and not jobs.
Touches:  reads .github/workflows/pr-checks.yml and .mergify.yml; runs the
          steps' own `run:` text with bash in a scratch git repository.
Does NOT: run GitHub Actions (the steps' `if` is evaluated with a stand-in).
Related:  tests/test_meh4440_batch_body_edit.py (when the job itself runs)
"""
import re
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
JOBS = yaml.safe_load((ROOT / ".github/workflows/pr-checks.yml").read_text(encoding="utf-8"))["jobs"]
STEPS = {s.get("name", "checkout"): s for s in JOBS["repo-guards"]["steps"]}
BRANCH = STEPS["Branch name matches the locked convention (MEH-1141)"]
SIZE = STEPS["Cap qa-artifacts growth (MEH-1156)"]
LINEAR = STEPS["Linear mentions in the title and body (rule 29, warn-only)"]
GUARDS = STEPS["Run every guard in scripts/checks/ (MEH-999)"]


def _bash(script: str, cwd: Path, **env: str) -> subprocess.CompletedProcess:
    # -e, as GitHub runs a `run:` step
    return subprocess.run(
        ["bash", "-e", "-c", script], cwd=cwd, capture_output=True, text=True,
        env={"PATH": "/usr/bin:/bin:/usr/local/bin", "HOME": str(cwd), **env}, check=False,
    )


def _applies(step: dict, *, event: str = "pull_request", base: str = "staging", head: str = "feature/meh-1-x", cancelled: bool = False, fork: bool = False) -> bool:
    expr = step["if"].removeprefix("${{").removesuffix("}}").strip()
    values = {
        "github.event.pull_request.head.repo.full_name": "someone/fork" if fork else "o/r",
        "github.repository": "o/r",
        "github.event_name": event,
        "github.base_ref": base,
        "github.head_ref": head,
    }
    for key, value in values.items():
        expr = expr.replace(key, repr(value))
    expr = expr.replace("cancelled()", str(cancelled)).replace("&&", " and ")
    return bool(eval(re.sub(r"!(?!=)", " not ", expr)))  # noqa: S307 - our own workflow file


@pytest.mark.parametrize("name", ["feature/meh-12-a-b", "levismadar80/meh-9", "dependabot/npm/x", "mergify/merge-queue/abc"])
def test_a_legal_branch_name_passes(name, tmp_path):
    assert _bash(BRANCH["run"], tmp_path, BRANCH=name).returncode == 0


@pytest.mark.parametrize("name", ["claude/x", "feature/no-card", "feature/meh-12-Upper", "test/gate", "x/feature/meh-1-a"])
def test_a_bad_branch_name_is_red(name, tmp_path):
    r = _bash(BRANCH["run"], tmp_path, BRANCH=name)
    assert r.returncode == 1 and "::error::" in r.stdout


def _pr_merge(repo: Path, files: dict[str, int], base_adds: dict[str, int] | None = None) -> None:
    """A repository whose HEAD is a PR's merge commit: first parent = base."""
    def git(*a: str) -> None:
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", *a], cwd=repo, check=True, capture_output=True)

    def commit(added: dict[str, int], msg: str) -> None:
        for path, size in added.items():
            (repo / path).parent.mkdir(parents=True, exist_ok=True)
            (repo / path).write_bytes(b"x" * size)
        git("add", "-A")
        git("commit", "--allow-empty", "-m", msg)

    git("init", "-b", "staging")
    commit({"a.txt": 1}, "root")
    git("checkout", "-b", "pr")
    commit(files, "pr")
    git("checkout", "staging")
    commit(base_adds or {}, "base moved")
    git("merge", "--no-ff", "-m", "merge", "pr")


MB = 1024 * 1024


@pytest.mark.parametrize("path", ["qa-artifacts/a.png", "frontend/qa-artifacts/deep/b.png", "qa-artifacts/תמונה.png"])
def test_more_than_2mb_is_red_at_any_depth(path, tmp_path):
    _pr_merge(tmp_path, {path: 3 * MB})
    r = _bash(SIZE["run"], tmp_path, **SIZE["env"])
    assert r.returncode == 1 and "grew by 3.00 MB" in r.stdout


def test_small_files_and_other_folders_and_the_base_pass(tmp_path):
    _pr_merge(tmp_path, {"qa-artifacts/a.png": MB, "docs/big.bin": 3 * MB}, {"qa-artifacts/not-mine.png": 3 * MB})
    r = _bash(SIZE["run"], tmp_path, **SIZE["env"])
    assert r.returncode == 0 and "(1.00 MB)" in r.stdout


def test_a_git_error_is_red_not_an_empty_list(tmp_path):
    assert _bash(SIZE["run"], tmp_path, **SIZE["env"]).returncode != 0


def test_the_checkout_holds_the_first_parent():
    assert STEPS["checkout"]["with"]["fetch-depth"] == 2
    assert "ref" not in STEPS["checkout"]["with"], "a head checkout has no base as its first parent"


@pytest.mark.parametrize("step", [BRANCH, SIZE])
def test_a_release_pr_is_exempt_and_nothing_else(step):
    assert not _applies(step, base="main", head="staging")
    assert _applies(step)
    assert _applies(step, base="main", head="feature/meh-1-x")
    assert _applies(step, head="mergify/merge-queue/abc")


def test_the_release_back_merge_is_not_blocked_by_its_name():
    assert not _applies(BRANCH, base="staging", head="main")
    assert _applies(BRANCH, base="staging", head="main", fork=True)
    assert _applies(SIZE, base="staging", head="main")


def test_linear_mentions_never_block():
    assert LINEAR["continue-on-error"] is True
    assert "${{" not in LINEAR["run"]


@pytest.mark.parametrize("step", [BRANCH, SIZE, LINEAR, GUARDS])
def test_one_red_step_does_not_hide_the_next(step):
    # Without a status function GitHub adds success(), and the step is skipped.
    assert "!cancelled()" in step["if"]
    assert _applies(step)
    assert not _applies(step, cancelled=True)


def test_ci_gate_reads_repo_guards_and_nobody_waits_for_a_removed_job():
    assert "repo-guards" in JOBS["ci-gate"]["needs"]
    gate = next(s["run"] for s in JOBS["ci-gate"]["steps"] if "check_ran()" in s.get("run", ""))
    assert 'check_ran "Repo guards" "$R_REPO_GUARDS"' in gate
    waited = (ROOT / ".mergify.yml").read_text(encoding="utf-8")
    for name in ("Branch name gate", "qa-artifacts size cap", "Linear mention guard"):
        assert not re.search(rf"check-\w+=.*{re.escape(name)}", waited)
