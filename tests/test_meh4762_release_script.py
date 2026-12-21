"""scripts/release/release.py (MEH-4762): the pure parts, no network.

The version bump and the grouping of merged PRs into release notes decide what
Sapir reads on the release PR, so they are pinned here.
"""

import importlib.util
from pathlib import Path

import pytest

_SPEC = importlib.util.spec_from_file_location(
    "release_script", Path(__file__).resolve().parents[1] / "scripts" / "release" / "release.py"
)
release = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(release)


def test_bump_patch_and_minor():
    assert release.bump("v1.5.48", minor=False) == "v1.5.49"
    assert release.bump("v1.5.48", minor=True) == "v1.6.0"


def test_bump_rejects_a_tag_that_is_not_semver():
    with pytest.raises(SystemExit):
        release.bump("v1.5", minor=False)


def test_group_notes_groups_by_prefix_and_drops_back_merges():
    notes = release.group_notes([
        "feat(join): newest businesses on /join (#7058)",
        "fix(map): one button (#7041)",
        "ci: npm audit (high) blocks the CI gate (#6959)",
        "chore: back-merge main after v1.5.48 (#7043)",
        "MEH-3531: one builder for a business that signs up (#7063)",
    ])
    assert notes.index("### Features") < notes.index("### Fixes") < notes.index("### CI, tests and docs")
    assert "- feat(join): newest businesses on /join (#7058)" in notes
    assert "back-merge" not in notes
    assert "### Other\n- MEH-3531: one builder" in notes


def test_group_notes_empty():
    assert release.group_notes([]) == "_No PRs since the last release._"


@pytest.mark.parametrize(
    ("case", "error"),
    [
        ("unmerged", "specified merged"),
        ("wrong_base", "specified merged"),
        ("old_commit", "current commit"),
        ("wrong_tag", "different commit"),
        ("same_tag", None),
    ],
)
def test_finish_is_bound_to_the_explicit_current_release(monkeypatch, case, error):
    sha = "a" * 40
    rel = {
        "number": 7071,
        "title": "Release v1.5.49 to production",
        "merged_at": "2026-12-21T10:00:00Z" if case != "unmerged" else None,
        "merge_commit_sha": sha,
        "body": release.MARK + "Synthetic notes",
        "head": {"ref": "staging", "repo": {"full_name": release.REPO}},
        "base": {"ref": "main" if case != "wrong_base" else "staging", "repo": {"full_name": release.REPO}},
    }
    reads = []

    def api(path, *extra):
        assert not extra, "the test must never publish or open anything"
        reads.append(path)
        if path == f"repos/{release.REPO}/pulls/7071":
            return rel
        if "base=staging" in path and case == "same_tag":
            return []
        pytest.fail(f"unexpected API lookup: {path}")

    def shell(*args, **kwargs):
        if args[:2] == ("git", "fetch"):
            return ""
        if args == ("git", "rev-parse", "origin/main"):
            return "b" * 40 if case == "old_commit" else sha
        if args == ("git", "tag", "--list", "v1.5.49"):
            return "v1.5.49"
        if args == ("git", "rev-parse", "refs/tags/v1.5.49^{commit}"):
            return "b" * 40 if case == "wrong_tag" else sha
        if args == ("git", "rev-list", "--count", "origin/staging..origin/main"):
            return "0"
        pytest.fail(f"unexpected command: {args}")

    monkeypatch.setattr(release, "gh", api)
    monkeypatch.setattr(release, "sh", shell)
    if error:
        with pytest.raises(SystemExit, match=error):
            release.finish(7071)
        assert len(reads) == 1
    else:
        release.finish(7071)
        assert len(reads) == 2
