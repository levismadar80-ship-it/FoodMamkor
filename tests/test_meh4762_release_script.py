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
        ("tag_only", None),
        ("stale", "notes do not match"),
        ("draft", "exists as a draft"),
    ],
)
def test_finish_is_bound_to_the_explicit_current_release(monkeypatch, case, error):
    sha = "a" * 40
    rel = {
        "number": 7071,
        "title": "Release v1.5.49 to production",
        "merged_at": "2026-12-21T10:00:00Z" if case != "unmerged" else None,
        "merge_commit_sha": sha,
        "body": release.MARK + f"\nPromotes staging (`{sha}`) to main. עברית",
        "head": {"sha": "c" * 40 if case == "stale" else sha, "ref": "staging", "repo": {"full_name": release.REPO}},
        "base": {"ref": "main" if case != "wrong_base" else "staging", "repo": {"full_name": release.REPO}},
    }
    reads = []

    def api(path, *extra):
        if path == "graphql" and case in {"same_tag", "tag_only", "draft"}:
            assert "tag=v1.5.49" in extra
            entry = None if case == "tag_only" else {"isDraft": case == "draft"}
            return {"data": {"repository": {"release": entry}}}
        if path.endswith("/releases") and case == "tag_only":
            body = Path(extra[-1].split("@", 1)[1]).read_text(encoding="utf-8")
            assert "עברית" in body and "Release PR: #7071" in body
            reads.append(path)
            return {"html_url": "https://example.test/release"}
        assert not extra, "the test must never publish or open anything"
        reads.append(path)
        if path == f"repos/{release.REPO}/pulls/7071":
            return rel
        if "base=staging" in path and case in {"same_tag", "tag_only"}:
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
        if args == ("git", "rev-parse", f"{sha}^1"):
            return "c" * 40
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
        assert len(reads) == (3 if case == "tag_only" else 2)


def test_prepare_keeps_stale_pr_intact(monkeypatch):
    monkeypatch.setattr(release, "pictures_note", lambda: None)
    monkeypatch.setattr(release, "sh", lambda *args: "b" * 40)
    monkeypatch.setattr(release, "open_release_pr", lambda: {"body": release.MARK + "old"})
    monkeypatch.setattr(release, "gh", lambda *args: pytest.fail("unexpected write"))
    with pytest.raises(SystemExit, match="notes do not match"):
        release.prepare(False, False)


@pytest.mark.parametrize("waiting", [[], [{"html_url": "https://github.com/x/pull/9"}]])
def test_prepare_says_when_product_pictures_wait(monkeypatch, capsys, waiting):
    monkeypatch.setattr(release, "gh", lambda path: waiting)
    release.pictures_note()
    assert ("pull/9" in capsys.readouterr().out) is bool(waiting)


def test_prepare_checks_the_rollback_target(monkeypatch):
    monkeypatch.setattr(release, "pictures_note", lambda: None)
    sha = "b" * 40
    body = release.MARK + f"\nPromotes staging (`{sha}`) to main.\n`main` is at `old`"
    monkeypatch.setattr(release, "sh", lambda *args: sha)
    monkeypatch.setattr(release, "open_release_pr", lambda: {"body": body})
    with pytest.raises(SystemExit, match="rollback target changed"):
        release.prepare(False, False)


def test_attribution_lines_above_the_notes_are_not_part_of_them():
    """A release PR opened from a project thread starts with who asked for it."""
    notes = release.MARK + "\n## Release"
    head = '<!-- claude-projects-attribution: {"github_login":"x"} -->\n_Requested by **x** · [t](https://e.x)_\n\n'
    assert release.release_body({"body": head + notes}) == notes
    assert release.release_body({"body": notes}) == notes
    assert not release.release_body({"body": "text\n" + notes}).startswith(release.MARK)


def _run(**over):
    return {"event": "workflow_dispatch", "status": "completed", "conclusion": "success", "html_url": "url",
            "display_title": release.PHONES, "created_at": "2026-12-31T08:00:00Z", **over}


_GREEN = [{"name": "Playwright E2E 1/3", "conclusion": "success"}, {"name": "burn-in", "conclusion": "skipped"}]


@pytest.mark.parametrize(
    ("runs", "jobs", "says"),
    [
        ([_run()], _GREEN, None),
        ([_run(event="schedule")], _GREEN, None),
        ([], [], "was not started"),
        ([_run(event="push")], _GREEN, "was not started"),
        ([_run(status="in_progress", conclusion=None), _run()], [], "not over"),
        ([_run(conclusion="failure"), _run()], _GREEN, "is red"),
        ([_run()], [*_GREEN, {"name": "WebKit", "conclusion": "failure"}], "WebKit"),
        ([_run()], [*_GREEN, {"name": "Every form", "conclusion": "cancelled"}], "Every form"),
    ],
)
def test_ready_needs_a_green_full_run_on_the_commit(runs, jobs, says):
    problem = release.full_run_problem(runs, jobs)
    assert problem is None if says is None else says in problem


@pytest.mark.parametrize(
    ("runs", "says"),
    [
        ([_run()], None),
        ([], "no whole order"),
        ([_run(display_title="Real iPhone check (BrowserStack)")], "no whole order"),
        ([_run(created_at="2026-12-29T20:00:00Z")], "no whole order"),
        ([_run(status="queued", conclusion=None)], "not over"),
        ([_run(conclusion="failure")], "is red"),
    ],
)
def test_ready_needs_an_order_on_real_phones_since_the_last_release(runs, says):
    problem = release.phones_problem(runs, "2026-12-29T20:18:00Z")
    assert problem is None if says is None else says in problem


def test_the_phone_round_has_the_name_the_script_looks_for():
    flow = Path(__file__).resolve().parents[1] / ".github" / "workflows" / "iphone-real-device.yml"
    assert f"inputs.what == 'order' && '{release.PHONES}'" in flow.read_text(encoding="utf-8")


def test_a_release_without_a_tag_is_said(monkeypatch):
    """v1.5.53 to v1.5.55 went out with no tag."""
    monkeypatch.setattr(release, "sh", lambda *args: "a\trefs/tags/v1.5.52\nb\trefs/tags/v1.5.55-rc1")
    assert "v1.5.55 has no tag" in release.untagged("v1.5.55")
    assert release.untagged("v1.5.52") is None


@pytest.mark.parametrize(("number", "state"), [(None, "MISSING"), ("b" * 40, "MISSING"), ("a" * 40, "OK")])
def test_release_pr_row(monkeypatch, number, state):
    monkeypatch.setattr(release, "whats_new_has", lambda version: version == "v1.5.56")
    pr = number and {"title": "Release v1.5.56 to production", "html_url": "u",
                     "body": release.MARK + f"\nPromotes staging (`{number}`) to main."}
    row, news = release.release_rows(pr, "a" * 40, "v1.5.55")
    assert (row.state, news.state) == (state, "OK")
    assert bool(row.problem()) is (state != "OK")


def test_prepare_uses_main_when_release_tags_lag(monkeypatch):
    def shell(*args):
        if args[:2] == ("git", "ls-remote"):
            return "abcdef\trefs/tags/v1.5.52\nabc123\trefs/tags/v1.5.56-rc1"
        assert args == ("git", "show", "origin/main:frontend/lib/whats-new.js")
        return '  { version: "1.5.55", items: 2 },\n  { version: "1.5.53", items: 1 },'

    monkeypatch.setattr(release, "sh", shell)
    assert release.bump(release.last_version(), minor=False) == "v1.5.56"


def test_prepare_never_reuses_a_newer_remote_tag(monkeypatch):
    def shell(*args):
        if args[:2] == ("git", "ls-remote"):
            return "abc\trefs/tags/v1.5.9\ndef\trefs/tags/v1.5.10"
        return '  { version: "1.5.8" },'

    monkeypatch.setattr(release, "sh", shell)
    assert release.last_version() == "v1.5.10"


def test_whats_new_must_be_the_current_entry(monkeypatch):
    monkeypatch.setattr(release, "sh", lambda *args: '  { version: "1.5.55" },\n  { version: "1.5.53" },')
    assert not release.whats_new_has("v1.5.53")
    assert release.whats_new_has("v1.5.55")


def test_unknown_main_version_stops_preparation(monkeypatch):
    monkeypatch.setattr(release, "sh", lambda *args: "")
    with pytest.raises(SystemExit, match="origin/main"):
        release.last_version()
