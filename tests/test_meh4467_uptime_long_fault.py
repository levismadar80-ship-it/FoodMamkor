"""MEH-4467: a production fault open for over an hour emails Sapir once.

Runs the real "Update the outage issue" step of uptime.yml, and the real
scripts/ci/uptime_long_fault.py it calls, against a fake `gh` that keeps one
issue in a file. Nothing here reads the workflow as text except to find the step.
"""

from __future__ import annotations

import json
import os
import stat
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "ci"))

import uptime_long_fault as ulf

T0 = datetime(2027, 1, 1, 0, 23, tzinfo=UTC)
TICK = timedelta(minutes=30)

FAKE_GH = """#!{python}
import json, os, sys
path, args = os.environ["FAKE_ISSUE"], sys.argv[1:]
issue = json.load(open(path)) if os.path.exists(path) else None
opt = lambda name: args[args.index(name) + 1]
verb = args[1]
if verb in os.environ.get("FAKE_FAIL", "").split():
    sys.exit(1)
if args[0] == "label":
    sys.exit(0)
if verb == "list":
    if issue and issue["state"] == opt("--state"):
        print(7 if issue["state"] == "open" else "7\\t" + issue["body"].split("\\n")[0])
    sys.exit(0)
if verb == "create":
    issue = {{"state": "open", "body": opt("--body"), "comments": []}}
    print("https://github.com/x/y/issues/7")
elif verb == "view":
    if "--jq" in args:
        print("\\n".join(l for l in issue["body"].split("\\n") if l.startswith("<!-- parts ")))
    else:
        print(json.dumps({{"body": issue["body"]}}))
elif verb == "edit":
    issue["body"] = opt("--body")
elif verb == "reopen":
    issue["state"] = "open"
elif verb == "comment":
    issue["comments"].append(opt("--body"))
elif verb == "close":
    issue["state"] = "closed"
    issue["comments"].append(opt("--comment"))
json.dump(issue, open(path, "w"))
"""


class Site:
    """One issue, one fake gh, and a clock that the ticks move."""

    def __init__(self, tmp: Path) -> None:
        self.tmp = tmp
        self.issue_file = tmp / "issue.json"
        gh = tmp / "gh"
        gh.write_text(FAKE_GH.format(python=sys.executable), encoding="utf-8")
        gh.chmod(gh.stat().st_mode | stat.S_IXUSR)
        self.env = {
            **os.environ,
            "PATH": f"{tmp}:{Path(sys.executable).parent}:{os.environ['PATH']}",
            "FAKE_ISSUE": str(self.issue_file),
            "RUNNER_TEMP": str(tmp),
            "RUN_URL": "https://run/1",
        }
        wf = yaml.safe_load(
            (ROOT / ".github/workflows/uptime.yml").read_text(encoding="utf-8")
        )
        steps = wf["jobs"]["probe"]["steps"]
        self.step = next(
            s["run"] for s in steps if s.get("name") == "Update the outage issue"
        )

    def issue(self) -> dict:
        return json.loads(self.issue_file.read_text(encoding="utf-8"))

    def mentions(self) -> list[str]:
        return [c for c in self.issue()["comments"] if "@levismadar80-ship-it" in c]

    def age(self, by: timedelta) -> None:
        """Time passes: every `since` in the stored state moves back."""
        issue = self.issue()
        state = ulf.read_state(issue["body"])
        for part in state.values():
            part["since"] = (
                datetime.fromisoformat(str(part["since"])) - by
            ).isoformat()
        issue["body"] = ulf.STATE.sub(
            lambda _: f"<!-- parts {json.dumps(state)} -->", issue["body"]
        )
        self.issue_file.write_text(json.dumps(issue), encoding="utf-8")

    def tick(self, *down: str, fail: str | None = None, broken: str = "") -> int:
        rows = "".join(f"{name}\tHTTP 503\n" for name in down)
        (self.tmp / "down.tsv").write_text(rows, encoding="utf-8")
        verdict = fail if fail is not None else ("1" if down else "0")
        done = subprocess.run(
            ["bash", "-c", self.step],
            cwd=ROOT,
            env={**self.env, "FAIL": verdict, "FAKE_FAIL": broken},
            check=False,
        )
        return done.returncode


@pytest.fixture
def site(tmp_path: Path) -> Site:
    return Site(tmp_path)


def test_an_hour_of_one_fault_is_one_mention_and_no_comment_per_tick(
    site: Site,
) -> None:
    assert site.tick("AI") == 0
    assert site.issue()["state"] == "closed"
    site.age(TICK)
    assert site.tick("AI") == 0
    assert site.issue()["state"] == "open"
    assert site.mentions() == []
    before = len(site.issue()["comments"])
    for _ in range(6):
        site.age(TICK)
        assert site.tick("AI") == 0
    assert len(site.mentions()) == 1
    assert "**AI**" in site.mentions()[0]
    assert len(site.issue()["comments"]) == before + 1


def test_a_second_fault_during_a_long_one_gets_its_own_mention(site: Site) -> None:
    site.tick("AI")
    for _ in range(4):
        site.age(TICK)
        site.tick("AI")
    for _ in range(4):
        site.tick("AI", "home page")
        site.age(TICK)
    told = site.mentions()
    assert len(told) == 2
    assert "home page" in told[1]
    assert "**AI**" not in told[1]


def test_no_verdict_from_the_probe_does_not_close_a_live_outage(site: Site) -> None:
    site.tick("AI")
    site.tick("AI")
    assert site.tick(fail="") != 0
    assert site.issue()["state"] == "open"
    assert site.tick() == 0
    assert site.issue()["state"] == "closed"


def test_an_issue_from_before_this_script_mentions_once_after_an_hour(
    site: Site,
) -> None:
    old = {
        "state": "open",
        "body": "OUTAGE OPENED 2027-01-01T00:50:00Z",
        "comments": [],
    }
    site.issue_file.write_text(json.dumps(old), encoding="utf-8")
    site.tick("AI")
    assert site.mentions() == []
    for _ in range(4):
        site.age(TICK)
        site.tick("AI")
    assert len(site.mentions()) == 1
    assert site.issue()["body"].startswith("OUTAGE OPENED 2027-01-01T00:50:00Z")


def test_a_mention_that_failed_is_sent_on_the_next_tick(site: Site) -> None:
    site.tick("AI")
    site.tick("AI")
    site.age(2 * TICK)
    assert site.tick("AI", broken="comment") != 0
    assert site.mentions() == []
    assert site.tick("AI") == 0
    assert len(site.mentions()) == 1


def test_a_failed_read_writes_nothing(site: Site) -> None:
    site.tick("AI")
    site.tick("AI")
    before = site.issue()
    assert site.tick("AI", broken="view") != 0
    assert site.issue() == before


@pytest.mark.parametrize(("minutes", "tells"), [(59, []), (60, ["AI"])])
def test_the_hour_is_sixty_minutes(minutes: int, tells: list[str]) -> None:
    state, _ = ulf.next_state({}, ["AI"], T0)
    assert ulf.next_state(state, ["AI"], T0 + timedelta(minutes=minutes))[1] == tells


def test_a_part_that_recovered_starts_a_new_fault() -> None:
    state, _ = ulf.next_state({}, ["AI"], T0)
    state, told = ulf.next_state(state, ["AI"], T0 + 2 * TICK)
    assert told == ["AI"]
    state, _ = ulf.next_state(state, [], T0 + 3 * TICK)
    assert state == {}
    state, _ = ulf.next_state(state, ["AI"], T0 + 4 * TICK)
    assert ulf.next_state(state, ["AI"], T0 + 6 * TICK)[1] == ["AI"]


@pytest.mark.parametrize(
    "line",
    [
        "<!-- parts nonsense -->",
        '<!-- parts {"AI": {"since": "x"}} -->',
        "<!-- parts [] -->",
    ],
)
def test_an_unreadable_state_line_starts_again(line: str) -> None:
    assert ulf.read_state(line) == {}
