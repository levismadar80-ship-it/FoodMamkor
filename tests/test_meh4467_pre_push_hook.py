"""The git pre-push hook stops a push that breaks a rules file (MEH-4467).

On 28/12/2026 a rules file already at its size cap was edited and pushed; CI
found it 45 minutes later, in the middle of a release. The hook runs here on a
small repo holding the real rules files and the real checks.
"""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
HOOK = "scripts/git-hooks/pre-push"
KEPT = (
    ".claude/rules",
    "CLAUDE.md",
    "*/CLAUDE.md",
    "docs/STANDING_RULES.md",
    "scripts",
)
RULE = ".claude/rules/testing-specs.md"


def _run(
    repo: Path, *cmd: str, stdin: str = "", **env: str
) -> subprocess.CompletedProcess:
    clean = {
        k: v for k, v in os.environ.items() if not k.startswith(("GITHUB_", "GIT_"))
    }
    return subprocess.run(
        cmd,
        cwd=repo,
        input=stdin,
        env={**clean, **env},
        capture_output=True,
        text=True,
        check=False,
    )


def _commit(repo: Path) -> None:
    _run(repo, "git", "add", "-A")
    done = _run(
        repo,
        "git",
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "commit",
        "-qm",
        "t",
    )
    assert done.returncode == 0, done.stderr


def _push(repo: Path, **env: str) -> subprocess.CompletedProcess:
    sha = _run(repo, "git", "rev-parse", "HEAD").stdout.strip()
    line = f"refs/heads/feature/meh-1-x {sha} refs/heads/feature/meh-1-x {'0' * 40}\n"
    return _run(repo, "bash", HOOK, stdin=line, **env)


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    listed = subprocess.run(
        ["git", "ls-files", "--", *KEPT],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    for name in {*listed, HOOK}:
        source = ROOT / name
        if source.is_file() and not source.is_symlink():
            (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, tmp_path / name)
    _run(tmp_path, "git", "init", "-q")
    _commit(tmp_path)
    _run(tmp_path, "git", "update-ref", "refs/remotes/origin/staging", "HEAD")
    return tmp_path


def test_a_rules_file_over_its_cap_is_stopped(repo: Path):
    rule = repo / RULE
    rule.write_text(
        rule.read_text(encoding="utf-8") + "- one more rule\n" * 200, encoding="utf-8"
    )
    _commit(repo)
    done = _push(repo)
    assert done.returncode == 1, done.stdout + done.stderr
    assert "over its size cap" in done.stderr
    assert RULE in done.stderr


def test_removed_rule_text_is_stopped_unless_declared(repo: Path):
    rule = repo / RULE
    text = rule.read_text(encoding="utf-8")
    rule.write_text(text[: len(text) // 2], encoding="utf-8")
    _commit(repo)
    done = _push(repo)
    assert done.returncode == 1, done.stdout + done.stderr
    assert "makes a protection smaller" in done.stderr
    assert (
        _push(
            repo, GUARDRAIL_CHANGE="moved to the notes, Sapir's word is in the PR"
        ).returncode
        == 0
    )


def test_other_changes_pass_without_running_anything(repo: Path):
    (repo / "scripts" / "new-tool.sh").write_text("echo hi\n", encoding="utf-8")
    _commit(repo)
    done = _push(repo)
    assert (done.returncode, done.stderr) == (0, "")


def test_deleting_a_branch_passes(repo: Path):
    line = f"(delete) {'0' * 40} refs/heads/feature/meh-1-x {'1' * 40}\n"
    assert _run(repo, "bash", HOOK, stdin=line).returncode == 0


def test_a_real_push_leaves_the_branch_as_it_was(repo: Path, tmp_path_factory):
    """Through git itself, from a linked worktree: there the GIT_DIR git hands
    the hook is an absolute path, which every git call in it obeys."""
    remote = tmp_path_factory.mktemp("remote")
    _run(remote, "git", "init", "-q", "--bare")
    tree = tmp_path_factory.mktemp("linked") / "tree"
    _run(repo, "git", "worktree", "add", "-q", "-b", "x", str(tree))
    rule = tree / ".claude/rules/scripts.md"
    rule.write_text(rule.read_text(encoding="utf-8") + "\n", encoding="utf-8")
    _commit(tree)
    before = _run(tree, "git", "rev-parse", "HEAD").stdout
    hooks = f"core.hooksPath={tree / 'scripts/git-hooks'}"
    done = _run(tree, "git", "-c", hooks, "push", str(remote), "HEAD:refs/heads/x")
    assert done.returncode == 0, done.stderr
    assert _run(tree, "git", "rev-parse", "HEAD").stdout == before
    assert _run(remote, "git", "rev-parse", "refs/heads/x").stdout == before
