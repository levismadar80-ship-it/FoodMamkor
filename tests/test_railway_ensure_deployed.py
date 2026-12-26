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
    """A Railway whose deployments per service the test sets; `asked` is what we told it to deploy."""
    state = {"rows": {}, "asked": [], "head": NEW}

    def run(*cmd):
        if cmd[0] == "gh":
            return state["head"] + "\n"
        service = cmd[cmd.index("--service") + 1]
        if cmd[1] == "redeploy":
            state["asked"].append((service, cmd[cmd.index("--commit") + 1]))
            return ""
        return json.dumps(state["rows"][service])

    monkeypatch.setattr(mod, "run", run)
    monkeypatch.setattr(mod, "WAIT_SECONDS", 0)
    monkeypatch.setenv("GH_REPO", "o/r")
    monkeypatch.setenv("GITHUB_REF_NAME", "main")
    return state


def test_railway_deployed_by_itself_nothing_is_asked(railway):
    railway["rows"] = {"web": [_row(NEW, "BUILDING"), _row(OLD)], "worker": [_row(NEW)]}
    assert mod.ensure(NEW, ["web", "worker"]) == 0
    assert railway["asked"] == []


def test_a_missed_push_is_deployed_by_its_own_commit(railway):
    """v1.5.51: the newest deployment is a redeploy of the old commit."""
    railway["rows"] = {
        "web": [_row(OLD), _row(OLD)],
        "worker": [_row(NEW)],
        "cron": [_row(NEW, "SKIPPED"), _row(OLD)],
    }
    assert mod.ensure(NEW, ["web", "worker", "cron"]) == 0
    assert railway["asked"] == [("web", NEW), ("cron", NEW)]


def test_an_older_commit_never_replaces_a_newer_one(railway):
    railway["rows"] = {"web": [_row(OLD)]}
    railway["head"] = "c" * 40
    assert mod.ensure(NEW, ["web"]) == 0
    assert railway["asked"] == []


def test_a_failed_build_is_red_and_not_asked_again(railway):
    railway["rows"] = {"web": [_row(NEW, "FAILED"), _row(OLD)]}
    assert mod.ensure(NEW, ["web"]) == 1
    assert railway["asked"] == []


def test_an_answer_without_commits_is_an_error_not_a_miss(railway):
    railway["rows"] = {"web": [{"status": "SUCCESS", "meta": {}}]}
    with pytest.raises(RuntimeError, match="changed shape"):
        mod.ensure(NEW, ["web"])
    assert railway["asked"] == []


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
