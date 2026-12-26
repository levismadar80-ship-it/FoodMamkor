"""scripts/ci/railway_ensure_deployed.py: a push Railway missed is deployed by commit."""

import importlib.util
import json
import re
from pathlib import Path

import pytest
import yaml

_spec = importlib.util.spec_from_file_location(
    "railway_ensure_deployed",
    Path(__file__).resolve().parents[1]
    / "scripts"
    / "ci"
    / "railway_ensure_deployed.py",
)
mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mod)

NEW, OLD = "a" * 40, "b" * 40


def _row(sha, status="SUCCESS"):
    return {"status": status, "meta": {"commitHash": sha}}


@pytest.fixture
def railway(monkeypatch):
    """A Railway on a fake clock. `rows[service]` is the answer to each poll in turn, the last one repeating."""
    state = {"rows": {}, "asked": [], "head": NEW, "now": 0, "builds": "SUCCESS"}

    def run(*cmd):
        if cmd[0] == "gh":
            return state["head"] + "\n"
        service = cmd[cmd.index("--service") + 1]
        if cmd[1] == "redeploy":
            state["asked"].append((service, cmd[cmd.index("--commit") + 1]))
            state["rows"][service] = [[_row(NEW, state["builds"]), _row(OLD)]]
            return ""
        polls = state["rows"][service]
        answer = polls.pop(0) if len(polls) > 1 else polls[0]
        if isinstance(answer, Exception):
            raise answer
        return json.dumps(answer)

    monkeypatch.setattr(mod, "run", run)
    monkeypatch.setattr(mod.time, "monotonic", lambda: state["now"])
    monkeypatch.setattr(
        mod.time, "sleep", lambda s: state.__setitem__("now", state["now"] + s)
    )
    monkeypatch.setenv("GH_REPO", "o/r")
    monkeypatch.setenv("GITHUB_REF_NAME", "main")
    return state


def test_railway_deployed_by_itself_nothing_is_asked(railway):
    railway["rows"] = {
        "web": [[_row(OLD)], [_row(NEW, "BUILDING"), _row(OLD)], [_row(NEW)]],
        "worker": [[_row(NEW)]],
    }
    assert mod.ensure(NEW, ["web", "worker"]) == 0
    assert railway["asked"] == []


def test_a_missed_push_is_deployed_by_its_own_commit(railway):
    """v1.5.51: the newest deployment is a redeploy of the old commit."""
    railway["rows"] = {
        "web": [[_row(OLD), _row(OLD)]],
        "worker": [[_row(NEW)]],
        "cron": [[_row(NEW, "SKIPPED"), _row(OLD)]],
        "replaced": [[_row(OLD), _row(NEW, "REMOVED")]],
    }
    assert mod.ensure(NEW, ["web", "worker", "cron", "replaced"]) == 0
    assert railway["asked"] == [("web", NEW), ("cron", NEW), ("replaced", NEW)]
    assert railway["now"] >= mod.OWN_DEPLOY_SECONDS


def test_an_older_commit_never_replaces_a_newer_one(railway):
    railway["rows"] = {"web": [[_row("c" * 40), _row(OLD)]]}
    railway["head"] = "c" * 40
    assert mod.ensure(NEW, ["web"]) == 0
    assert railway["asked"] == []


@pytest.mark.parametrize("status", ["FAILED", "CRASHED"])
def test_a_build_that_fails_later_is_red(railway, status, capsys):
    railway["rows"] = {"web": [[_row(NEW, "BUILDING")], [_row(NEW, status), _row(OLD)]]}
    assert mod.ensure(NEW, ["web"]) == 1
    assert railway["asked"] == []
    assert "Deploy Latest Commit" in capsys.readouterr().out


def test_a_deployment_that_never_comes_up_is_red(railway):
    railway["rows"] = {"web": [[_row(OLD)]]}
    railway["builds"] = "NEEDS_APPROVAL"
    assert mod.ensure(NEW, ["web"]) == 1
    assert railway["asked"] == [("web", NEW)]


def test_one_bad_answer_is_tried_again_and_does_not_stop_the_others(railway):
    railway["rows"] = {
        "web": [RuntimeError("503"), [_row(NEW)]],
        "worker": [[_row(OLD)]],
    }
    assert mod.ensure(NEW, ["web", "worker"]) == 0
    assert railway["asked"] == [("worker", NEW)]


def test_an_answer_without_commits_is_an_error_not_a_miss(railway, capsys):
    railway["rows"] = {"web": [[{"status": "SUCCESS", "meta": {}}]]}
    assert mod.ensure(NEW, ["web"]) == 1
    assert railway["asked"] == []
    assert "changed shape" in capsys.readouterr().out


def test_the_workflow_covers_every_service_railway_deploys():
    """A service added to .railway/railway.ts is also watched after a push."""
    root = Path(__file__).resolve().parents[1]
    declared = (root / ".railway" / "railway.ts").read_text(encoding="utf-8")
    names = set(
        re.findall(
            r'service\(\s*(?:isProduction \? )?"([^"]+)"(?: : "([^"]+)")?', declared
        )
    )
    services = {name for pair in names for name in pair if name}
    assert services == {
        "FoodMamkor",
        "outbox-worker-az6J",
        "outbox-worker",
        "backup-cron",
    }
    jobs = yaml.safe_load(
        (root / ".github/workflows/deploy.yml").read_text(encoding="utf-8")
    )["jobs"]
    asked = {
        env: next(
            s["run"]
            for s in jobs[env]["steps"]
            if "railway_ensure_deployed" in s.get("run", "")
        )
        for env in ("production", "staging")
    }
    assert asked["production"].endswith(
        '"$SERVICE_NAME" outbox-worker-az6J backup-cron'
    )
    assert asked["staging"].endswith('"$SERVICE_NAME" outbox-worker')
