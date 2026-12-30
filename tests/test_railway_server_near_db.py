"""scripts/ci/railway_server_near_db.py: a server that landed far from its database is moved.

States: near · far once, then near a moment later · far then near after a move ·
far every time · a newer push before the move, or while the move is on its way ·
a second deployment of the same commit · the new deployment never comes up ·
out of time · the live site, which is only told.
"""

import importlib.util
import json
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
CI = ROOT / "scripts" / "ci"
SHA = "a" * 40
SITE = "https://staging.example.test"


@pytest.fixture
def near(monkeypatch):
    """The script on a fake clock and a fake Railway; `far` is what each measurement finds."""
    monkeypatch.syspath_prepend(str(CI))
    monkeypatch.delitem(sys.modules, "railway_ensure_deployed", raising=False)
    spec = importlib.util.spec_from_file_location(
        "railway_server_near_db", CI / "railway_server_near_db.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    state = {
        "far": [],
        "moves": 0,
        "head": SHA,
        "comes_up": True,
        "now": 0.0,
        "rows": [],
    }
    mod.state = state

    def run(*cmd):
        if cmd[0] == "gh":
            return state["head"] + "\n"
        if cmd[1] == "redeploy":
            assert cmd == ("railway", "redeploy", "--service", "web", "--yes")
            state["moves"] += 1
            return ""
        moved = state["moves"]
        if moved and state["rows"]:
            row = state["rows"].pop(0) if len(state["rows"]) > 1 else state["rows"][0]
            return json.dumps([row])
        status = "SUCCESS" if state["comes_up"] or not moved else "BUILDING"
        return json.dumps(
            [{"id": f"d{moved}", "status": status, "meta": {"commitHash": SHA}}]
        )

    monkeypatch.setattr(mod.railway, "run", run)
    monkeypatch.setattr(mod, "distance_ms", lambda site: state["far"].pop(0))
    monkeypatch.setattr(mod.time, "monotonic", lambda: state["now"])
    monkeypatch.setattr(
        mod.time, "sleep", lambda s: state.__setitem__("now", state["now"] + s)
    )
    monkeypatch.setenv("GH_REPO", "o/r")
    monkeypatch.setenv("GITHUB_REF_NAME", "staging")
    return mod


def test_a_near_server_is_left_alone(near, capsys):
    near.state["far"] = [4.0]
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == 0
    assert "::warning" not in capsys.readouterr().out


def test_a_far_server_is_moved_and_measured_again(near, capsys):
    near.state["far"] = [60.0, 55.0, 4.0]
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == 1
    assert "::warning" not in capsys.readouterr().out


def test_it_gives_up_after_two_moves_and_says_so(near, capsys):
    near.state["far"] = [60.0, 60.0, 50.0, 50.0, 40.0, 41.0]
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == near.MOVES
    assert "40 ms, still far" in capsys.readouterr().out


def test_the_live_site_is_only_told(near, capsys):
    near.state["far"] = [60.0, 60.0]
    near.keep_near(SHA, "web", SITE, only_warn=True)
    assert near.state["moves"] == 0
    assert "::warning" in capsys.readouterr().out


def test_an_older_commit_never_replaces_a_newer_one(near, capsys):
    near.state["far"] = [60.0, 60.0]
    near.state["head"] = "c" * 40
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == 0
    assert "newer push" in capsys.readouterr().out


def test_one_slow_measurement_moves_nothing(near, capsys):
    near.state["far"] = [60.0, 4.0]
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == 0
    assert near.state["now"] == near.AGAIN_SECONDS
    assert "::warning" not in capsys.readouterr().out


def row(name, status, commit=SHA):
    return {"id": name, "status": status, "meta": {"commitHash": commit}}


@pytest.mark.parametrize(
    "rows",
    [
        [row("newer", "SUCCESS", "c" * 40)],
        [row("d1", "BUILDING"), row("newer", "SUCCESS", "c" * 40)],
        [row("d1", "BUILDING"), row("d2", "SUCCESS")],
    ],
    ids=["a newer push first", "a newer push while building", "deployed again"],
)
def test_another_deployment_on_the_way_ends_it(near, capsys, rows):
    near.state["far"] = [60.0, 60.0]
    near.state["rows"] = rows
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == 1
    assert "another deployment took its place" in capsys.readouterr().out


def test_no_move_starts_when_time_is_up(near, capsys, monkeypatch):
    near.state["far"] = [60.0, 60.0]
    monkeypatch.setattr(near, "LAST_MOVE_SECONDS", near.AGAIN_SECONDS - 1)
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == 0
    assert "still far" in capsys.readouterr().out


def test_a_move_that_never_comes_up_is_said(near, capsys):
    near.state["far"] = [60.0, 60.0]
    near.state["comes_up"] = False
    near.keep_near(SHA, "web", SITE, only_warn=False)
    assert near.state["moves"] == 1
    assert "not up after" in capsys.readouterr().out


def test_the_distance_is_what_the_database_adds(near, monkeypatch):
    spec = importlib.util.spec_from_file_location(
        "fresh_near_db", CI / "railway_server_near_db.py"
    )
    fresh = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fresh)
    monkeypatch.setattr(
        fresh, "answer_ms", lambda url: 290.0 if url.endswith("/readiness") else 250.0
    )
    assert fresh.distance_ms(SITE) == 40.0


def test_staging_is_moved_and_production_is_only_told():
    jobs = yaml.safe_load(
        (ROOT / ".github/workflows/deploy.yml").read_text(encoding="utf-8")
    )["jobs"]
    lines = {
        env: next(
            s["run"]
            for s in jobs[env]["steps"]
            if "railway_server_near_db" in s.get("run", "")
        )
        for env in ("production", "staging")
    }
    assert lines["staging"].split()[-1] == "https://staging.mehamakor.co.il"
    assert lines["production"].split()[-2:] == [
        "https://mehamakor.co.il",
        "--only-warn",
    ]
