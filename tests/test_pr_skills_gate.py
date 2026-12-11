"""
Module:   test_pr_skills_gate
Purpose:  Runs the real .claude/hooks/pr_skills_gate.py as a subprocess with
          hook-shaped JSON. Each red case has a green twin built from the same
          body, differing only in what the session ran, so a gate that stopped
          firing goes red here.
Touches:  a tmp AGENT_GUARD_DIR and a tmp body file only.
Related:  .claude/hooks/pr_skills_gate.py · .claude/hooks/agent_guardrails.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
GATE = REPO / ".claude" / "hooks" / "pr_skills_gate.py"
GUARD = REPO / ".claude" / "hooks" / "agent_guardrails.py"
SID = "session-pr-gate"
# Shaped like real bodies on merged PRs (#5412 and #5669, 11/12 measurement).
BODY = "## What\nx\n\nSkills: hebrew-content-writer, clarify (copy checked by the thread), mehamakor-dod n/a.\n"


@pytest.fixture
def env(tmp_path):
    e = dict(os.environ, AGENT_GUARD_DIR=str(tmp_path / "guard"))
    return e


def _run(
    script: Path, payload: dict, env: dict, *args: str
) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(script), *args],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )


def _ran(env: dict, *skills: str) -> None:
    for s in skills:
        _run(
            GUARD,
            {"session_id": SID, "tool_name": "Skill", "tool_input": {"skill": s}},
            env,
            "mark-skill",
        )


def _bash(cmd: str) -> dict:
    return {"session_id": SID, "tool_name": "Bash", "tool_input": {"command": cmd}}


def test_body_file_names_a_skill_that_never_ran_is_blocked(env, tmp_path):
    body = tmp_path / "body.md"
    body.write_text(BODY, encoding="utf-8")
    cmd = f"gh api repos/o/r/pulls -f title=t -F body=@{body}"
    _ran(env, "hebrew-content-writer")
    r = _run(GATE, _bash(cmd), env)
    assert r.returncode == 2
    assert (
        "clarify" in r.stderr
        and "hebrew-content-writer," not in r.stderr.split("names")[1].split("but")[0]
    )


def test_same_body_passes_once_every_named_skill_ran(env, tmp_path):
    body = tmp_path / "body.md"
    body.write_text(BODY, encoding="utf-8")
    cmd = f"gh api repos/o/r/pulls -f title=t -F body=@{body}"
    _ran(env, "hebrew-content-writer", "clarify")
    assert _run(GATE, _bash(cmd), env).returncode == 0


def test_plugin_prefixed_run_counts(env, tmp_path):
    body = tmp_path / "body.md"
    body.write_text("Skills: critique\n", encoding="utf-8")
    _ran(env, "impeccable:critique")
    assert _run(GATE, _bash(f"gh pr create --body-file {body}"), env).returncode == 0


def test_mcp_update_pull_request_is_gated(env):
    payload = {
        "session_id": SID,
        "tool_name": "mcp__github__update_pull_request",
        "tool_input": {"body": BODY},
    }
    assert _run(GATE, payload, env).returncode == 2
    _ran(env, "hebrew-content-writer", "clarify")
    assert _run(GATE, payload, env).returncode == 0


def test_honest_no_is_not_claimed(env, tmp_path):
    body = tmp_path / "body.md"
    body.write_text(
        "Skills: clarify not run — no new copy; mehamakor-dod n/a\n", encoding="utf-8"
    )
    assert (
        _run(
            GATE, _bash(f"gh api -X PATCH repos/o/r/pulls/5 -F body=@{body}"), env
        ).returncode
        == 0
    )


def test_other_commands_and_reads_pass(env):
    for cmd in (
        "git status",
        "gh api repos/o/r/pulls/5/requested_reviewers -f 'reviewers[]=x'",
        "echo 'Skills: clarify' > notes.md",
    ):
        assert _run(GATE, _bash(cmd), env).returncode == 0, cmd


def test_inline_body_is_read_from_the_command(env):
    cmd = "gh pr edit 5 --body 'Skills: clarify'"
    assert _run(GATE, _bash(cmd), env).returncode == 2
    _ran(env, "clarify")
    assert _run(GATE, _bash(cmd), env).returncode == 0


def test_none_fit_line_claims_nothing(env, tmp_path):
    # Real line, PR #6261: a skill named inside a «none fit» explanation.
    body = tmp_path / "body.md"
    body.write_text(
        "Skills: none fit — internal metric (`israeli-privacy-shield` was read through the Privacy line)\n",
        encoding="utf-8",
    )
    assert _run(GATE, _bash(f"gh pr create --body-file {body}"), env).returncode == 0
