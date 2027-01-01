"""scripts/release/register_release.py: a merged release is published by itself (MEH-4821)."""

import datetime as dt
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "release"))
import register_release as reg  # noqa: E402
import release  # noqa: E402

NOW = dt.datetime(2027, 1, 1, 22, 0, tzinfo=dt.timezone.utc)
OLD, NEW = "a" * 40, "b" * 40


def pr(number, version, sha, day, **over):
    head = {"sha": sha[::-1], "ref": "staging", "repo": {"full_name": release.REPO}}
    return {"number": number, "title": f"Release {version} to production", "merged_at": f"{day}T10:00:00Z",
            "merge_commit_sha": sha, "head": head,
            "body": f"{release.MARK}\nPromotes staging (`{head['sha']}`) to main.\nnotes of {version}", **over}


class World:
    """GitHub and git as the script sees them."""

    def __init__(self, monkeypatch, prs, *, releases=(), ahead="1", main=NEW, back=(), closed_back=(), refuse=()):
        self.published, self.opened = [], []
        self.token_used = None

        def gh(path, *extra):
            if path.endswith("/releases") and extra:
                fields = dict(e.split("=", 1) for e in extra if "=" in e)
                if fields["tag_name"] in refuse:
                    sys.exit("error: gh api: HTTP 403")
                notes = Path(fields["body"][1:]).read_text(encoding="utf-8")
                self.published.append((fields["tag_name"], fields["target_commitish"], fields["make_latest"], notes))
                return {"html_url": "u"}
            if path.endswith("/pulls") and extra:
                self.opened.append(extra)
                self.token_used = reg.os.environ.get("GH_TOKEN")
                return {"number": 9, "html_url": "u"}
            assert not extra, path
            if "/releases?" in path:
                return [{"tag_name": t, "draft": False} for t in releases]
            if "state=closed&base=main" in path:
                return prs
            if "state=closed&base=staging" in path:
                return list(closed_back)
            if "state=open&base=staging" in path:
                return list(back)
            return pytest.fail(path)

        def sh(*args, **_):
            if args[1] == "tag":
                return ""
            if args[1] == "merge-base":
                return args[2]
            if args[1] == "log":
                return "fix: what really went out (#1)"
            return ahead if args[1] == "rev-list" else main

        for module in (release, reg):
            monkeypatch.setattr(module, "gh", gh)
            monkeypatch.setattr(module, "sh", sh)


def test_every_missed_release_is_published_oldest_first(monkeypatch):
    # v1.5.53 to v1.5.56: nobody ran `finish`, and nothing said so.
    prs = [pr(2, "v1.5.56", NEW, "2027-01-01"), pr(1, "v1.5.55", OLD, "2026-12-31")]
    world = World(monkeypatch, prs, releases=["v1.5.52"])
    assert reg.register(NOW) == []
    assert [(v, sha, latest) for v, sha, latest, _ in world.published] == [
        ("v1.5.55", OLD, "false"), ("v1.5.56", NEW, "true")]
    assert "notes of v1.5.56" in world.published[1][3]
    assert "title=chore: back-merge main after v1.5.56" in world.opened[0]


def test_a_second_run_does_nothing(monkeypatch):
    world = World(monkeypatch, [pr(2, "v1.5.56", NEW, "2027-01-01")], releases=["v1.5.56"], ahead="0")
    assert reg.register(NOW) == []
    assert not world.published and not world.opened


@pytest.mark.parametrize("over", [
    {"merged_at": None},
    {"merged_at": "2026-11-01T10:00:00Z"},
    {"title": "Release v1.5.56: a focused patch"},
    {"body": "written by hand"},
    {"head": {"sha": "c" * 40, "ref": "staging", "repo": {"full_name": "someone/fork"}}},
    {"head": {"sha": "c" * 40, "ref": "feature/x", "repo": {"full_name": release.REPO}}},
])
def test_only_a_release_the_script_opened_and_she_merged_counts(monkeypatch, over):
    world = World(monkeypatch, [pr(2, "v1.5.56", NEW, "2027-01-01", **over)])
    assert reg.register(NOW) == []
    assert not world.published and not world.opened


def test_one_refused_release_is_reported_and_the_next_is_still_published(monkeypatch):
    prs = [pr(1, "v1.5.55", OLD, "2026-12-31"), pr(2, "v1.5.56", NEW, "2027-01-01")]
    world = World(monkeypatch, prs, refuse=["v1.5.55"])
    problems = reg.register(NOW)
    assert len(problems) == 1 and "v1.5.55 (#1)" in problems[0] and "403" in problems[0]
    assert [v for v, *_ in world.published] == ["v1.5.56"]


def test_notes_written_before_staging_moved_are_replaced_by_what_went_out(monkeypatch):
    stale = pr(2, "v1.5.55", NEW, "2027-01-01", body=f"{release.MARK}\nPromotes staging (`{'d' * 40}`) to main.\nold list")
    world = World(monkeypatch, [stale])
    assert reg.register(NOW) == []
    notes = world.published[0][3]
    assert "what really went out" in notes and "old list" not in notes


def test_a_back_merge_that_was_closed_is_not_opened_again_every_hour(monkeypatch):
    world = World(monkeypatch, [pr(2, "v1.5.56", NEW, "2027-01-01")], releases=["v1.5.56"],
                  closed_back=[{"title": "chore: back-merge main after v1.5.56"}])
    assert reg.register(NOW) == []
    assert not world.opened


def test_a_hotfix_on_main_after_the_release_gets_no_back_merge_from_here(monkeypatch):
    world = World(monkeypatch, [pr(2, "v1.5.56", NEW, "2027-01-01")], main="e" * 40)
    assert reg.register(NOW) == []
    assert world.published and not world.opened


def test_the_back_merge_is_opened_with_the_apps_token_only(monkeypatch):
    monkeypatch.setenv("GH_TOKEN", "own")
    monkeypatch.setenv("BACK_MERGE_TOKEN", "app")
    world = World(monkeypatch, [pr(2, "v1.5.56", NEW, "2027-01-01")])
    assert reg.register(NOW) == []
    assert world.token_used == "app"
    assert reg.os.environ["GH_TOKEN"] == "own"


def test_dry_run_creates_nothing(monkeypatch, capsys):
    world = World(monkeypatch, [pr(2, "v1.5.56", NEW, "2027-01-01")])
    assert reg.register(NOW, dry=True) == []
    assert not world.published and not world.opened
    assert "would publish v1.5.56" in capsys.readouterr().out
