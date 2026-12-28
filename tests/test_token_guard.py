"""
Module:   test_token_guard (MEH-4467)
Purpose:  Runs the real scripts/hooks/token_guard.py and
          scripts/usage/thread_usage_report.py as subprocesses with
          hook-shaped JSON. Each blocking rule has a red case and a green case
          that differs only in the thing the rule reads, so a rule that
          stopped firing goes red.
Touches:  a tmp AGENT_GUARD_DIR only.
Related:  scripts/hooks/token_guard.py · scripts/usage/thread_usage_report.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
GUARD = REPO / "scripts" / "hooks" / "token_guard.py"
REPORT = REPO / "scripts" / "usage" / "thread_usage_report.py"


def _run(guard_dir: Path, sub: str, payload) -> subprocess.CompletedProcess:
    env = {**os.environ, "AGENT_GUARD_DIR": str(guard_dir)}
    raw = payload if isinstance(payload, str) else json.dumps(payload)
    return subprocess.run(
        [sys.executable, str(GUARD), sub],
        input=raw,
        text=True,
        capture_output=True,
        env=env,
        check=False,
    )


def _bash(guard_dir: Path, command: str, **extra) -> subprocess.CompletedProcess:
    return _run(
        guard_dir,
        "bash",
        {
            "session_id": "s1",
            "hook_event_name": "PreToolUse",
            "tool_name": "Bash",
            "tool_input": {"command": command, **extra},
        },
    )


def _audit(guard_dir: Path) -> list[dict]:
    return [
        json.loads(line)
        for f in sorted((guard_dir / "audit").glob("*.jsonl"))
        for line in f.read_text(encoding="utf-8").splitlines()
    ]


@pytest.mark.parametrize(
    ("blocked", "allowed"),
    [
        ("sleep 61", "sleep 60"),
        ("sleep 2m", "sleep 1m"),
        ("sleep 1m 30s", "sleep 30s"),
        ("npm run build && sleep 600 && gh run list", "npm run build && gh run list"),
        ("gh run watch 123", "gh run view 123"),
        ("sleep 55; sleep 55", "sleep 55"),
        (
            "S=600; sleep $S",
            "for i in 1 2 3; do git push && break; sleep $((2 * i)); done",
        ),
        (
            "for i in $(seq 20); do sleep 30; done",
            "for f in *.png; do cwebp $f; sleep 1; done",
        ),
        ("sleep 300", 'git commit -m "fix: remove sleep 300 from the poller"'),
        ("gh run watch 5", 'git commit -m "docs: never use gh run watch"'),
        ("watch -n 5 ls", "echo watch this"),
        ("sleep 300", 'git commit -m "stop; sleep 300 is gone"'),
        ("watch -n 5 ls", "npx vitest watch foo"),
        ("sleep 300", "cat > note.md <<'EOF'\nthen sleep 300 here\nEOF"),
        (
            "while true; do gh api repos/o/r/pulls/5 --jq .mergeable_state; sleep 10; done",
            "gh api repos/o/r/pulls/5 --jq .mergeable_state",
        ),
        ("gh pr checks 12 --watch", "gh pr checks 12"),
        ("watch -n 30 gh run list", "gh run list"),
        (
            "while true; do gh api repos/o/r/actions/runs/1 --jq .status; sleep 20; done",
            "for i in 1 2 3; do git push && break; sleep 4; done",
        ),
        (
            "until gh pr checks 5 | grep -q pass; do sleep 30; done",
            "until test -f out.txt; do sleep 5; done",
        ),
        (
            "until curl -s https://api.github.com/repos/o/r/commits/abc/status | grep -q success; do sleep 15; done",
            "until curl -s localhost:8000/status; do sleep 2; done",
        ),
    ],
)
def test_wait_is_blocked_and_its_twin_is_not(tmp_path, blocked, allowed):
    red = _bash(tmp_path, blocked)
    assert red.returncode == 2, red.stderr
    assert "send_later" in red.stderr
    green = _bash(tmp_path, allowed)
    assert green.returncode == 0, green.stderr


def test_fourth_ci_read_in_ten_minutes_is_blocked(tmp_path):
    codes = [
        _bash(tmp_path, "gh run view 99 --json status").returncode for _ in range(4)
    ]
    assert codes == [0, 0, 0, 2]
    other = _run(
        tmp_path,
        "bash",
        {
            "session_id": "s9",
            "tool_name": "Bash",
            "tool_input": {"command": "gh run view 99"},
        },
    )
    assert other.returncode == 0  # counted per session
    assert _bash(tmp_path, "git status").returncode == 0  # not a CI read


@pytest.mark.parametrize(
    "not_a_poll",
    [
        "gh pr view 12 --json body",
        "gh run view 77 --log-failed",
        "gh run view 77 --job 9 --log",
        'git commit -m "gh pr checks 5"',
    ],
)
def test_reads_that_are_not_status_polls_are_never_counted(tmp_path, not_a_poll):
    assert [_bash(tmp_path, not_a_poll).returncode for _ in range(5)] == [0] * 5


def test_refused_reads_do_not_extend_the_window(tmp_path):
    for _ in range(6):
        _bash(tmp_path, "gh pr checks 5")
    stamps = (tmp_path / "sessions" / "s1.ci-reads").read_text().split()
    assert len(stamps) == 3


def test_blocked_command_is_redacted_in_the_log(tmp_path):
    secret = "ghp_" + "a" * 36
    _bash(tmp_path, f'curl -H "Authorization: token {secret}" x; sleep 300')
    assert secret not in json.dumps(_audit(tmp_path))


def test_block_is_written_to_the_audit_log(tmp_path):
    _bash(tmp_path, "sleep 300")
    rows = _audit(tmp_path)
    assert [(r["decision"], r["reason"], r["session"]) for r in rows] == [
        ("block", "wait-gate", "s1")
    ]


def test_wait_ok_lets_it_run_and_logs_the_reason(tmp_path):
    res = _bash(tmp_path, "sleep 300  # wait-ok: rate-limit reset in 5 min")
    assert res.returncode == 0
    rows = _audit(tmp_path)
    assert [(r["decision"], r["reason"], r["summary"]) for r in rows] == [
        ("allow", "wait-ok", "rate-limit reset in 5 min")
    ]


def test_background_command_is_not_a_wait_in_the_turn(tmp_path):
    assert _bash(tmp_path, "sleep 900", run_in_background=True).returncode == 0
    assert _bash(tmp_path, "sleep 900", run_in_background=False).returncode == 2


def test_unreadable_payload_fails_open(tmp_path):
    assert _run(tmp_path, "bash", "not json").returncode == 0


def test_agent_records_the_model_and_never_blocks(tmp_path):
    for ti in (
        {"model": "haiku", "subagent_type": "Explore", "prompt": "x"},
        {"prompt": "y"},
    ):
        res = _run(
            tmp_path,
            "agent",
            {"session_id": "s2", "tool_name": "Agent", "tool_input": ti},
        )
        assert res.returncode == 0
    assert [r["summary"] for r in _audit(tmp_path)] == [
        "model=haiku type=Explore",
        "model=(default) type=general-purpose",
    ]


def test_weekly_report_counts_per_session(tmp_path):
    audit = tmp_path / "audit"
    audit.mkdir()
    day = "2026-12-08"
    rows = [
        {
            "ts": f"{day}T08:00:00+00:00",
            "session": "aaa",
            "event": "PostToolUse",
            "tool": "Bash",
            "decision": "ran",
            "reason": "",
            "summary": "ls",
        },
        {
            "ts": f"{day}T10:30:00+00:00",
            "session": "aaa",
            "event": "PostToolUse",
            "tool": "Read",
            "decision": "ran",
            "reason": "",
            "summary": "f",
        },
        {
            "ts": f"{day}T09:00:00+00:00",
            "session": "aaa",
            "event": "PreToolUse",
            "tool": "Agent",
            "decision": "ran",
            "reason": "subagent",
            "summary": "model=haiku type=Explore",
        },
        {
            "ts": f"{day}T09:10:00+00:00",
            "session": "aaa",
            "event": "PreToolUse",
            "tool": "Bash",
            "decision": "block",
            "reason": "wait-gate",
            "summary": "x",
        },
        {
            "ts": f"{day}T09:00:00+00:00",
            "session": "bbb",
            "event": "PostToolUse",
            "tool": "Edit",
            "decision": "ran",
            "reason": "",
            "summary": "f",
        },
    ]
    (audit / f"{day}.jsonl").write_text(
        "\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8"
    )
    (audit / "2026-11-01.jsonl").write_text(
        json.dumps(rows[0]) + "\n", encoding="utf-8"
    )
    env = {**os.environ, "AGENT_GUARD_DIR": str(tmp_path)}
    out = subprocess.run(
        [sys.executable, str(REPORT), "--until", day],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    table = [line for line in out.splitlines() if line.startswith(("| aaa", "| bbb"))]
    assert table == [
        "| aaa | 2 | 1 | haiku 1 | 1 | 0 | 2.5 |",
        "| bbb | 1 | 0 | - | 0 | 0 | 0.0 |",
    ]
    assert "Subagents by model: haiku 1" in out


def test_weekly_report_says_when_there_is_nothing(tmp_path):
    env = {**os.environ, "AGENT_GUARD_DIR": str(tmp_path)}
    out = subprocess.run(
        [sys.executable, str(REPORT)],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert "No audit lines" in out
