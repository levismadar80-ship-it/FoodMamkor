"""scripts/release/release.py (MEH-4467 item 4): the pure parts, no network.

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
