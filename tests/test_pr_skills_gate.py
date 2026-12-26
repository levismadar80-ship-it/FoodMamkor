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
    e = dict(
        os.environ, AGENT_GUARD_DIR=str(tmp_path / "guard"), PR_SKILLS_GATE_CHANGED=""
    )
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


def test_mcp_create_pull_request_is_gated(env):
    payload = {
        "session_id": SID,
        "tool_name": "mcp__github__create_pull_request",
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
        _run(GATE, _bash(f"gh api repos/o/r/pulls -F body=@{body}"), env).returncode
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
    cmd = "git checkout -b x && gh pr create --body 'Skills: clarify'"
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


def test_prose_word_that_is_a_skill_name_is_not_claimed(env, tmp_path):
    # «audit» and «batch» are skills; only an item's first word is a claim.
    body = tmp_path / "body.md"
    body.write_text(
        "Skills: mehamakor-dod n/a; ran an audit of copy by hand via scripts/batch.sh\n",
        encoding="utf-8",
    )
    assert _run(GATE, _bash(f"gh pr create --body-file {body}"), env).returncode == 0


def test_heredoc_body_file_written_in_the_same_command_is_read(env):
    cmd = "cat > /nonexistent/b.md <<'X'\nSkills: clarify\nX\ngh api repos/o/r/pulls -F body=@/nonexistent/b.md"
    assert _run(GATE, _bash(cmd), env).returncode == 2


def test_relative_body_path_resolves_against_session_cwd(env, tmp_path):
    (tmp_path / "b.md").write_text("Skills: clarify\n", encoding="utf-8")
    payload = dict(_bash("gh pr create --body-file b.md"), cwd=str(tmp_path))
    assert _run(GATE, payload, env).returncode == 2


def test_editing_a_pr_is_not_gated(env, tmp_path):
    # Another session may add the E2E quote (rule 40) without the skills.
    body = tmp_path / "body.md"
    body.write_text(BODY, encoding="utf-8")
    assert (
        _run(
            GATE, _bash(f"gh api -X PATCH repos/o/r/pulls/5 -F body=@{body}"), env
        ).returncode
        == 0
    )
    upd = {
        "session_id": SID,
        "tool_name": "mcp__github__update_pull_request",
        "tool_input": {"body": BODY},
    }
    assert _run(GATE, upd, env).returncode == 0


# --- required skills by changed files (MEH-4731) ---

def _create(tmp_path) -> dict:
    f = tmp_path / "body.md"
    f.write_text("Skills: none fit — test\n", encoding="utf-8")
    return _bash(f"gh pr create --base staging -F {f}")


def test_changed_component_without_web_design_guidelines_is_blocked(env, tmp_path):
    env["PR_SKILLS_GATE_CHANGED"] = "frontend/components/Card.tsx\ndocs/x.md"
    r = _run(GATE, _create(tmp_path), env)
    assert r.returncode == 2
    assert "web-design-guidelines" in r.stderr


def test_changed_component_passes_once_the_skills_ran(env, tmp_path):
    env["PR_SKILLS_GATE_CHANGED"] = "frontend/app/[locale]/page.tsx"
    # MEH-3816 (21/12): critique, polish and screenshot-review joined the UI rows; arrange on 25/12.
    _ran(env, "web-design-guidelines", "critique", "polish", "arrange", "screenshot-review")
    assert _run(GATE, _create(tmp_path), env).returncode == 0


def test_changed_component_with_only_the_first_skill_is_still_blocked(env, tmp_path):
    env["PR_SKILLS_GATE_CHANGED"] = "frontend/app/[locale]/page.tsx"
    _ran(env, "web-design-guidelines")
    r = _run(GATE, _create(tmp_path), env)
    assert r.returncode == 2
    assert "critique" in r.stderr


def test_migration_needs_privacy_shield_even_if_line_says_not_run(env, tmp_path):
    env["PR_SKILLS_GATE_CHANGED"] = "backend/alembic/versions/abc_add.py"
    f = tmp_path / "body.md"
    f.write_text("Skills: israeli-privacy-shield not run — small\n", encoding="utf-8")
    r = _run(GATE, _bash(f"gh pr create -F {f}"), env)
    assert r.returncode == 2
    assert "israeli-privacy-shield" in r.stderr


def test_files_outside_the_policy_need_nothing(env, tmp_path):
    env["PR_SKILLS_GATE_CHANGED"] = "frontend/components/Card.test.js\nbackend/app/routers/x.py"
    assert _run(GATE, _create(tmp_path), env).returncode == 0
