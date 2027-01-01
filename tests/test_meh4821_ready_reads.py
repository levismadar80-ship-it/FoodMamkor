"""scripts/release/ready_reads.py: a checklist row is OK only when GitHub shows it."""

import datetime as dt
import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("ready_reads", ROOT / "scripts/release/ready_reads.py")
mod = importlib.util.module_from_spec(spec)
sys.modules["ready_reads"] = mod
spec.loader.exec_module(mod)

SHA = "0d52c6075149a8da7e8be91514f5ea4e29694021"


def check(conclusion, at="2027-01-01T10:00:00Z", status="completed"):
    return {"conclusion": conclusion, "status": status, "started_at": at, "html_url": "u"}


@pytest.mark.parametrize(
    ("runs", "state"),
    [
        ([check("success")], "OK"),
        ([check("failure")], "MISSING"),
        ([check("skipped")], "MISSING"),
        ([], "MISSING"),
        ([check("success"), check("failure", "2027-01-01T11:00:00Z")], "MISSING"),
        ([check("success"), check("skipped", "2027-01-01T11:00:00Z")], "OK"),
        ([check("success"), check(None, "2027-01-01T11:00:00Z", "in_progress")], "MISSING"),
    ],
)
def test_gate_reads_its_newest_real_run(runs, state):
    row = mod.check_row("CI gate (required)", runs)
    assert row.state == state
    assert bool(row.problem()) is (state != "OK")


def test_swipe_red_blocks_and_not_run_only_informs():
    assert mod.swipe_row([check("failure")]).problem()
    never = mod.swipe_row([])
    assert never.state == "MISSING"
    assert never.problem() is None


def deploys(*seen):
    """Runs newest first, each (conclusion, the wait step, TARGET_STATUS)."""
    runs = [{"id": i, "status": "completed", "conclusion": c, "html_url": f"u{i}"} for i, (c, _, _) in enumerate(seen)]
    return mod.deploy_row(
        runs,
        lambda i: [{"id": i, "steps": [{"name": mod.WAIT_STEP, "conclusion": seen[i][1]}]}],
        lambda i: f"TARGET_STATUS: {seen[i][2]}",
    )


CONFIRMED = ("success", "success", "confirmed")
TIMEOUT = ("success", "success", "timeout")
SKIPPED = ("success", "skipped", "")


@pytest.mark.parametrize(
    ("seen", "state"),
    [
        ([CONFIRMED], "OK"),
        ([SKIPPED, SKIPPED, CONFIRMED], "OK"),
        ([TIMEOUT, CONFIRMED], "MISSING"),
        # The docs-only push after an unconfirmed build is green and checked nothing.
        ([SKIPPED, TIMEOUT, CONFIRMED], "MISSING"),
        ([SKIPPED], "MISSING"),
        ([("failure", "success", "confirmed"), CONFIRMED], "MISSING"),
        ([], "MISSING"),
    ],
)
def test_staging_is_ok_only_behind_a_build_seen_live(seen, state):
    assert deploys(*seen).state == state


def test_the_names_it_looks_for_are_in_the_workflows():
    flows = ROOT / ".github/workflows"
    deploy_flow = (flows / "post-deploy-checks.yml").read_text(encoding="utf-8")
    assert f"name: {mod.WAIT_STEP}" in deploy_flow
    assert "TARGET_STATUS: ${{" in deploy_flow
    assert mod.PICTURES in (flows / "release-pictures.yml").read_text(encoding="utf-8")
    assert "הגרסאות בתמונות אומתו" in (ROOT / "scripts/release/home_pictures.mjs").read_text(encoding="utf-8")
    assert mod.SWIPE in (flows / "ios-safari-check.yml").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("text", "state"),
    [
        (f"**הגרסאות בתמונות אומתו.**\n- עומד לעלות: צפוי {SHA[:9]}", "OK"),
        ("**הגרסאות בתמונות אומתו.**\n- עומד לעלות: צפוי 3e0c0699a", "MISSING"),
        (f"**התמונות לא מספיקות כהוכחה:** {SHA[:9]}", "MISSING"),
    ],
)
def test_pictures_must_be_of_this_commit(text, state):
    bot = {"user": {"login": "github-actions[bot]"}, "body": f"{mod.PICTURES}\n{text}"}
    assert mod.pictures_row([bot], SHA).state == state
    assert mod.pictures_row([{**bot, "user": {"login": "someone"}}], SHA).state == "MISSING"


def test_old_or_red_backup_drill_informs_and_does_not_block():
    today = dt.date(2027, 1, 1)
    run = {"conclusion": "success", "created_at": "2026-12-28T04:00:00Z", "html_url": "u"}
    assert mod.backup_row([run], today).state == "OK"
    for bad in ([{**run, "conclusion": "failure"}], [{**run, "created_at": "2026-12-20T04:00:00Z"}], []):
        row = mod.backup_row(bad, today)
        assert (row.state, row.problem()) == ("MISSING", None)


def test_a_failed_read_is_not_read_blocks_and_hides_no_other_row():
    def gh(path):
        sys.exit("error: gh api: HTTP 502")

    got = {row.name: row for row in mod.rows(gh, lambda _: "", "o/r", SHA, {"number": 1})}
    assert {row.state for row in got.values()} == {"NOT READ"}
    assert all(got[gate].problem() for gate in mod.GATES)
    assert got["home page pictures"].problem()
    assert got["error budget"].problem() is None
