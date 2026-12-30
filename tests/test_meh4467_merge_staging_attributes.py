"""scripts/merge-staging.sh settles a generated file's conflict (MEH-4467).

On 25/12/2026 docs/CI_CATALOG.md was in the script's rebuild list but had no
merge driver in .gitattributes, so ~20 queued PRs stopped on it. Two ways back
to that: a rebuilt file with no driver, and a branch cut before the driver was
added, because git reads the branch's own .gitattributes during a merge.
"""

from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts" / "merge-staging.sh"
DOC = "docs/CI_CATALOG.md"


def _git(cwd: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
        cwd=cwd,
        check=True,
        capture_output=True,
        text=True,
    ).stdout


def test_every_rebuilt_file_has_a_merge_driver() -> None:
    block = re.search(
        r"^regen_files=\((.*?)\)",
        SCRIPT.read_text(encoding="utf-8"),
        re.DOTALL | re.MULTILINE,
    )
    assert block
    files = block.group(1).split()
    assert DOC in files
    out = _git(REPO, "check-attr", "merge", "--", *files)
    missing = [line for line in out.splitlines() if not line.endswith(": merge: regen")]
    assert missing == []


def test_a_branch_older_than_the_driver_merges(tmp_path: Path) -> None:
    origin = tmp_path / "origin"
    origin.mkdir()
    _git(origin, "init", "-q", "-b", "staging")
    (origin / "docs").mkdir()
    (origin / "scripts").mkdir()
    shutil.copy(SCRIPT, origin / "scripts" / "merge-staging.sh")
    (origin / DOC).write_text("count 1\n", encoding="utf-8")
    _git(origin, "add", ".")
    _git(origin, "commit", "-qm", "base")

    work = tmp_path / "work"
    _git(tmp_path, "clone", "-q", str(origin), str(work))
    _git(work, "config", "user.name", "t")
    _git(work, "config", "user.email", "t@example.com")
    _git(work, "checkout", "-qb", "feature")
    (work / DOC).write_text("count 2\n", encoding="utf-8")
    _git(work, "commit", "-qam", "branch")

    (origin / DOC).write_text("count 3\n", encoding="utf-8")
    (origin / ".gitattributes").write_text(f"{DOC} merge=regen\n", encoding="utf-8")
    _git(origin, "add", ".")
    _git(origin, "commit", "-qm", "staging moves, the driver arrives")

    # The rebuild step fails here (the toy repo has no generators), so the exit
    # code is 1 either way: what counts is that the merge went through.
    run = subprocess.run(
        ["bash", "scripts/merge-staging.sh"],
        cwd=work,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert "conflicts left for you" not in run.stdout, run.stdout
    assert _git(work, "diff", "--name-only", "--diff-filter=U") == ""
    assert len(_git(work, "log", "-1", "--format=%P").split()) == 2


def test_a_plain_merge_does_not_drop_what_staging_added(tmp_path: Path) -> None:
    """30/12/2026: four PRs were merged by hand and kept their own old copy."""
    origin = tmp_path / "origin"
    (origin / "docs").mkdir(parents=True)
    (origin / "scripts").mkdir()
    _git(origin, "init", "-q", "-b", "staging")
    shutil.copy(SCRIPT, origin / "scripts" / "merge-staging.sh")
    (origin / DOC).write_text("count 1\n", encoding="utf-8")
    (origin / ".gitattributes").write_text(f"{DOC} merge=regen\n", encoding="utf-8")
    _git(origin, "add", ".")
    _git(origin, "commit", "-qm", "base")

    work = tmp_path / "work"
    _git(tmp_path, "clone", "-q", str(origin), str(work))
    _git(work, "config", "user.name", "t")
    _git(work, "config", "user.email", "t@example.com")
    _git(work, "checkout", "-qb", "feature")
    # The clone learns its drivers from the script's first run.
    subprocess.run(["bash", "scripts/merge-staging.sh"], cwd=work, capture_output=True, timeout=120, check=False)
    (work / DOC).write_text("count 2\n", encoding="utf-8")
    _git(work, "commit", "-qam", "branch")
    (origin / DOC).write_text("count 3\n", encoding="utf-8")
    _git(origin, "commit", "-qam", "staging moves")
    _git(work, "fetch", "-q", "origin")

    run = subprocess.run(
        ["git", "merge", "--no-edit", "origin/staging"],
        cwd=work,
        capture_output=True,
        text=True,
        check=False,
    )
    assert run.returncode != 0
    assert _git(work, "diff", "--name-only", "--diff-filter=U").split() == [DOC]
    assert "bash scripts/merge-staging.sh" in run.stderr


def test_a_file_staging_stopped_keeping_is_dropped(tmp_path: Path) -> None:
    """docs/release/action-map.md left the repo while ~25 open PRs had changed it."""
    gone = re.search(r"^retired=\(([^\s)]+)", SCRIPT.read_text(encoding="utf-8"), re.M)
    assert gone
    doc = gone.group(1)
    origin = tmp_path / "origin"
    (origin / "scripts").mkdir(parents=True)
    (origin / doc).parent.mkdir(parents=True)
    _git(origin, "init", "-q", "-b", "staging")
    shutil.copy(SCRIPT, origin / "scripts" / "merge-staging.sh")
    (origin / doc).write_text("count 1\n", encoding="utf-8")
    _git(origin, "add", ".")
    _git(origin, "commit", "-qm", "base")

    work = tmp_path / "work"
    _git(tmp_path, "clone", "-q", str(origin), str(work))
    _git(work, "config", "user.name", "t")
    _git(work, "config", "user.email", "t@example.com")
    _git(work, "checkout", "-qb", "feature")
    (work / doc).write_text("count 2\n", encoding="utf-8")
    _git(work, "commit", "-qam", "branch")
    _git(origin, "rm", "-q", doc)
    _git(origin, "commit", "-qm", "not committed any more")

    run = subprocess.run(
        ["bash", "scripts/merge-staging.sh"],
        cwd=work,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert "conflicts left for you" not in run.stdout, run.stdout
    assert _git(work, "ls-files", "--", doc) == ""
    assert len(_git(work, "log", "-1", "--format=%P").split()) == 2
