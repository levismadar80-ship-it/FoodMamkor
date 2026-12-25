"""
Module:   test_workflow_git_show_paths
Purpose:  A workflow that reads a file of another branch with
          `git show origin/<branch>:<path>` names the file itself. `git show`
          does not follow a symlink, and every .claude/skills/<name> is one: the
          conflict helper died on that line (exit 128) and proposed nothing.
Related:  .github/workflows/sync-generated-conflicts.yml
History:  MEH-4467 (creation)
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GIT_SHOW = re.compile(r"git show origin/[\w-]+:([\w./-]+)")


def _paths_read() -> list[tuple[str, str]]:
    return [
        (workflow.name, path)
        for workflow in sorted((ROOT / ".github/workflows").glob("*.yml"))
        for path in GIT_SHOW.findall(workflow.read_text(encoding="utf-8"))
    ]


def test_the_workflows_name_real_files() -> None:
    read = _paths_read()
    assert read, "control: no workflow reads a file of another branch any more"
    for workflow, path in read:
        assert (ROOT / path).is_file(), f"{workflow}: {path} does not exist"
        links = [p for p in Path(path).parents if (ROOT / p).is_symlink()]
        assert not links, f"{workflow}: {path} goes through the symlink {links[0]}"
