"""
Module:   test_agent_guardrails (MEH-4377)
Purpose:  Runs the real hook script (.claude/hooks/agent_guardrails.py) and the
          real installer as subprocesses with hook-shaped JSON, and asserts the
          exit code and what they wrote. Every rule has a red case and a green
          case built from the same input, so a rule that stopped firing goes red.
Touches:  a tmp AGENT_GUARD_DIR only.
Related:  .claude/hooks/agent_guardrails.py · .claude/hooks/install_thread_settings.py
"""

from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
GUARD = REPO / ".claude" / "hooks" / "agent_guardrails.py"
INSTALL = REPO / ".claude" / "hooks" / "install_thread_settings.py"

CLEAN = (
    "שלום, ראיתי את העמוד שלכם ושמחה לספר שהכנו לכם עמוד במהמקור. אשמח לשמוע מה דעתכם."
)
SID = "session-test-1"


def _env(tmp: Path, **extra: str) -> dict:
    env = dict(os.environ)
    env["AGENT_GUARD_DIR"] = str(tmp)
    env["CLAUDE_CODE_SESSION_ID"] = SID
    env.update(extra)
    return env


def run(
    tmp: Path, *args: str, stdin: str = "", **extra: str
) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(GUARD), *args],
        input=stdin,
        capture_output=True,
        text=True,
        env=_env(tmp, **extra),
        check=False,
    )


def hook(
    tmp: Path, cmd: str, tool: str, tool_input: dict, session: str = SID
) -> subprocess.CompletedProcess:
    payload = {
        "session_id": session,
        "hook_event_name": "PreToolUse",
        "tool_name": tool,
        "tool_input": tool_input,
    }
    return run(tmp, cmd, stdin=json.dumps(payload, ensure_ascii=False))


def approve_text(
    tmp: Path, text: str, kind: str = "message"
) -> subprocess.CompletedProcess:
    f = tmp / "draft.txt"
    f.write_text(text, encoding="utf-8")
    return run(
        tmp,
        "approve",
        "--kind",
        kind,
        "--approved-by",
        "cmsg_TEST1",
        "--quote",
        "מאשרת",
        "--text-file",
        str(f),
    )


def mark(tmp: Path, skill: str) -> None:
    assert hook(tmp, "mark-skill", "Skill", {"skill": skill}).returncode == 0


GMAIL = "mcp__Gmail__send_message"


def gmail(body: str) -> dict:
    return {"to": ["owner@example.com"], "subject": "מהמקור", "body": body}


# --- lint -------------------------------------------------------------------


@pytest.mark.parametrize(
    "text,needle",
    [
        (CLEAN + " 😊", "emoji"),
        ("1️⃣ " + CLEAN, "emoji"),  # keycap numbering counts as an emoji
        (CLEAN + "!", "exclamation"),
        ("אנחנו מחברים יצרנים מקומיים לקונים ומספרים עליהם", "yatzran"),
        ("האתר הוא marketplace לאוכל מקומי ולא מגזין בכלל", "marketplace"),
        ("הנה הטיוטה https://mehamakor.co.il/v/abc123 תגידו מה דעתכם עליה", "/c/"),
    ],
)
def test_lint_flags_each_rule(tmp_path: Path, text: str, needle: str) -> None:
    f = tmp_path / "m.txt"
    f.write_text(text, encoding="utf-8")
    r = run(tmp_path, "lint", str(f))
    assert r.returncode == 1 and needle in r.stdout, r.stdout


def test_lint_passes_clean_text_and_the_licence_carve_out(tmp_path: Path) -> None:
    f = tmp_path / "m.txt"
    f.write_text(
        CLEAN
        + "\nמספר רישיון יצרן מופיע בעמוד.\nhttps://mehamakor.co.il/v/a https://mehamakor.co.il/c/b",
        "utf-8",
    )
    r = run(tmp_path, "lint", str(f))
    assert r.returncode == 0, r.stdout


# --- approve + gate ---------------------------------------------------------


def test_gmail_send_blocked_without_approval_then_allowed(tmp_path: Path) -> None:
    r = hook(tmp_path, "gate", GMAIL, gmail(CLEAN))
    assert r.returncode == 2 and "no approval" in r.stderr
    mark(tmp_path, "anthropic-skills:hebrew-human-comments")
    a = approve_text(tmp_path, "מהמקור\n" + CLEAN)
    assert a.returncode == 0, a.stderr
    assert hook(tmp_path, "gate", GMAIL, gmail(CLEAN)).returncode == 0
    # a changed text is a different message: blocked again
    assert (
        hook(tmp_path, "gate", GMAIL, gmail(CLEAN + " ועוד משפט שלא אושר")).returncode
        == 2
    )


def test_approve_requires_the_writing_skill_in_this_session(tmp_path: Path) -> None:
    mark(tmp_path, "critique")  # some other skill is not enough
    a = approve_text(tmp_path, CLEAN)
    assert a.returncode == 2 and "hebrew-human-comments" in a.stderr
    assert not (tmp_path / "approvals.jsonl").exists()
    mark(tmp_path, "hebrew-human-comments")
    assert approve_text(tmp_path, CLEAN).returncode == 0


def test_skill_from_another_session_does_not_count(tmp_path: Path) -> None:
    assert (
        hook(
            tmp_path,
            "mark-skill",
            "Skill",
            {"skill": "hebrew-human-comments"},
            session="other",
        ).returncode
        == 0
    )
    assert approve_text(tmp_path, CLEAN).returncode == 2


def test_post_needs_the_instagram_skill(tmp_path: Path) -> None:
    mark(tmp_path, "hebrew-human-comments")
    assert approve_text(tmp_path, CLEAN, kind="post").returncode == 2
    mark(tmp_path, "mehamakor-instagram-posts")
    assert approve_text(tmp_path, CLEAN, kind="post").returncode == 0


def test_approve_refuses_text_that_breaks_rules(tmp_path: Path) -> None:
    mark(tmp_path, "hebrew-human-comments")
    a = approve_text(tmp_path, CLEAN + "!")
    assert a.returncode == 2 and "exclamation" in a.stderr


def test_gate_lints_even_an_approved_text(tmp_path: Path) -> None:
    # an entry written by hand around `approve` still cannot carry an emoji out
    (tmp_path / "approvals.jsonl").write_text(
        json.dumps(
            {
                "ts": dt.datetime.now(dt.timezone.utc).isoformat(),
                "kind": "message",
                "text": CLEAN + " 😊",
                "refs": [],
            },
            ensure_ascii=False,
        )
        + "\n",
        "utf-8",
    )
    r = hook(tmp_path, "gate", GMAIL, gmail(CLEAN + " 😊"))
    assert r.returncode == 2 and "emoji" in r.stderr


def test_approval_expires(tmp_path: Path) -> None:
    old = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=49)).isoformat()
    (tmp_path / "approvals.jsonl").write_text(
        json.dumps(
            {"ts": old, "kind": "message", "text": "מהמקור " + CLEAN, "refs": []},
            ensure_ascii=False,
        )
        + "\n",
        "utf-8",
    )
    assert hook(tmp_path, "gate", GMAIL, gmail(CLEAN)).returncode == 2


# --- Chrome -----------------------------------------------------------------

TYPE = "mcp__claude-in-chrome__computer"


def test_chrome_typing_a_message_needs_approval_but_a_search_does_not(
    tmp_path: Path,
) -> None:
    assert (
        hook(
            tmp_path, "gate", TYPE, {"action": "type", "text": "עוגות חיפה"}
        ).returncode
        == 0
    )
    assert (
        hook(
            tmp_path, "gate", TYPE, {"action": "click", "coordinate": [1, 2]}
        ).returncode
        == 0
    )
    piece = "ראיתי את העמוד שלכם ושמחה לספר שהכנו לכם עמוד"
    assert (
        hook(tmp_path, "gate", TYPE, {"action": "type", "text": piece}).returncode == 2
    )
    mark(tmp_path, "hebrew-human-comments")
    assert approve_text(tmp_path, CLEAN).returncode == 0
    # a piece of an approved message, typed in chunks, passes
    assert (
        hook(tmp_path, "gate", TYPE, {"action": "type", "text": piece}).returncode == 0
    )


def test_chrome_paste_through_javascript_is_gated(tmp_path: Path) -> None:
    code = (
        "const dt=new DataTransfer();dt.setData('text/plain','"
        + CLEAN
        + "');el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt}))"
    )
    assert (
        hook(
            tmp_path,
            "gate",
            "mcp__claude-in-chrome__javascript_tool",
            {"action": "javascript_exec", "text": code},
        ).returncode
        == 2
    )
    plain = "document.querySelector('h1').textContent"
    assert (
        hook(
            tmp_path, "gate", "mcp__claude-in-chrome__javascript_tool", {"text": plain}
        ).returncode
        == 0
    )


def test_opt_out_blocks_opening_the_chat(tmp_path: Path) -> None:
    (tmp_path / "opt-outs.txt").write_text(
        "# test\n054-000-0001\nעסק לדוגמה שהוסר\n", "utf-8"
    )
    nav = "mcp__claude-in-chrome__navigate"
    r = hook(
        tmp_path,
        "gate",
        nav,
        {"url": "https://web.whatsapp.com/send?phone=972540000001"},
    )
    assert r.returncode == 2 and "removed" in r.stderr
    assert (
        hook(
            tmp_path,
            "gate",
            nav,
            {"url": "https://web.whatsapp.com/send?phone=972540000002"},
        ).returncode
        == 0
    )
    assert (
        hook(tmp_path, "gate", nav, {"url": "https://mehamakor.co.il/he"}).returncode
        == 0
    )
    r = hook(tmp_path, "gate", GMAIL, gmail("שלום עסק לדוגמה שהוסר, " + CLEAN))
    assert r.returncode == 2 and "removed" in r.stderr


# --- Cloudinary, Metricool, other tools ------------------------------------


def test_cloudinary_delete_needs_its_id_approved(tmp_path: Path) -> None:
    tool, ti = "mcp__Cloudinary__delete-asset", {"request": {"asset_id": "a" * 32}}
    assert hook(tmp_path, "gate", tool, ti).returncode == 2
    a = run(
        tmp_path,
        "approve",
        "--kind",
        "ref",
        "--approved-by",
        "cmsg_TEST2",
        "--quote",
        "תמחק",
        "--ref",
        "a" * 32,
    )
    assert a.returncode == 0, a.stderr
    assert hook(tmp_path, "gate", tool, ti).returncode == 0
    assert (
        hook(tmp_path, "gate", tool, {"request": {"asset_id": "b" * 32}}).returncode
        == 2
    )


def test_metricool_post_text_is_gated(tmp_path: Path) -> None:
    tool = "mcp__Metricool_Social_Media_Management__createScheduledPost"
    ti = {
        "blogId": "1",
        "date": "2026-12-07T10:00:00+02:00",
        "info": json.dumps({"text": CLEAN}, ensure_ascii=False),
    }
    assert hook(tmp_path, "gate", tool, ti).returncode == 2
    mark(tmp_path, "mehamakor-instagram-posts")
    assert approve_text(tmp_path, CLEAN, kind="post").returncode == 0
    assert hook(tmp_path, "gate", tool, ti).returncode == 0


def test_ungated_tools_pass_and_bad_input_fails_closed(tmp_path: Path) -> None:
    assert hook(tmp_path, "gate", "Read", {"file_path": "/x"}).returncode == 0
    assert (
        hook(tmp_path, "gate", "mcp__Gmail__search_threads", {"query": "x"}).returncode
        == 0
    )
    assert run(tmp_path, "gate", stdin="not json").returncode == 2
    assert run(tmp_path, "audit", stdin="not json").returncode == 0


# --- audit ------------------------------------------------------------------


def test_audit_writes_one_redacted_line(tmp_path: Path) -> None:
    secret = "ghp_" + "A" * 36
    payload = {
        "session_id": SID,
        "hook_event_name": "PostToolUse",
        "tool_name": "Bash",
        "tool_input": {
            "command": f"curl -H 'Authorization: token {secret}' https://api.github.com"
        },
    }
    assert run(tmp_path, "audit", stdin=json.dumps(payload)).returncode == 0
    lines = [
        ln
        for f in (tmp_path / "audit").glob("*.jsonl")
        for ln in f.read_text("utf-8").splitlines()
    ]
    assert len(lines) == 1
    rec = json.loads(lines[0])
    assert (
        rec["tool"] == "Bash"
        and "[REDACTED]" in rec["summary"]
        and secret not in lines[0]
    )


# --- installer --------------------------------------------------------------


def _install(tmp: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(INSTALL), "--out-dir", str(tmp), *args],
        capture_output=True,
        text=True,
        check=False,
    )


def test_installer_against_the_real_repo_settings(tmp_path: Path) -> None:
    r = _install(tmp_path)
    assert r.returncode == 0, r.stderr
    data = json.loads((tmp_path / ".claude" / "settings.json").read_text("utf-8"))
    assert "Stop" not in data["hooks"]
    commands = [
        h["command"] for es in data["hooks"].values() for e in es for h in e["hooks"]
    ]
    assert not any("CLAUDE_PROJECT_DIR" in c or "git rev-parse" in c for c in commands)
    assert any(c.endswith('agent_guardrails.py" gate') for c in commands)
    # every hook file the commands name exists
    for c in commands:
        for part in c.split('"'):
            if part.startswith(str(REPO)):
                assert Path(part).exists(), part
    deny = data["permissions"]["deny"]
    assert f"Edit(/{REPO.as_posix()}/backend/app/main.py)" in deny
    assert "Read(.env)" in deny  # a bare name keeps matching at any depth
    assert "Bash(rm *)" in deny
    assert _install(tmp_path, "--check").returncode == 0


def test_installer_keeps_stop_on_request_and_never_overwrites_a_foreign_file(
    tmp_path: Path,
) -> None:
    assert _install(tmp_path, "--with-stop").returncode == 0
    assert (
        "Stop"
        in json.loads((tmp_path / ".claude" / "settings.json").read_text("utf-8"))[
            "hooks"
        ]
    )
    other = tmp_path / "other"
    (other / ".claude").mkdir(parents=True)
    (other / ".claude" / "settings.json").write_text("{}", "utf-8")
    r = _install(other)
    assert r.returncode == 2 and "not written by this installer" in r.stderr
    assert (other / ".claude" / "settings.json").read_text("utf-8") == "{}"
