"""
Module:   test_picture_guard (MEH-4467)
Purpose:  Runs the real scripts/hooks/picture_guard.py as a subprocess with
          hook-shaped JSON: a page picture taken by the session's own script is
          refused until the session asked screens.mjs what already exists.
Touches:  a tmp AGENT_GUARD_DIR and tmp scripts only.
Related:  scripts/hooks/picture_guard.py · scripts/qa/screens.mjs
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
GUARD = Path(os.environ.get("PICTURE_GUARD", REPO / "scripts/hooks/picture_guard.py"))
SHOT = "await page.goto('https://example.test/join'); await page.screenshot({ path: 'a.png' });"
CHECK = "node scripts/qa/screens.mjs check --routes /join"


@pytest.fixture
def run(tmp_path):
    def _run(command, session="s1", raw=None):
        payload = {
            "session_id": session,
            "hook_event_name": "PreToolUse",
            "tool_name": "Bash",
            "cwd": str(tmp_path),
            "tool_input": {"command": command},
        }
        return subprocess.run(
            [sys.executable, str(GUARD)],
            input=json.dumps(payload) if raw is None else raw,
            text=True,
            capture_output=True,
            env={**os.environ, "AGENT_GUARD_DIR": str(tmp_path / "guard")},
            check=False,
        )

    (tmp_path / "shoot.mjs").write_text(SHOT)
    (tmp_path / "sums.mjs").write_text("console.log(1 + 1)")
    (tmp_path / "mock.mjs").write_text(
        "await page.setContent(html); await page.screenshot({ path: 'm.png' });"
    )
    return _run


@pytest.mark.parametrize(
    "command",
    [
        "node shoot.mjs",
        "cd . && BASE=x timeout 90 node shoot.mjs --wide",
        f'node -e "{SHOT}"',
        f"node --input-type=module <<'EOF'\n{SHOT}\nEOF",
        f"cat > new.mjs <<'EOF'\n{SHOT}\nEOF\nnode new.mjs",
        "python3 - <<'EOF'\npage.goto('https://example.test')\npage.screenshot(path='a.png')\nEOF",
        "npx playwright screenshot https://example.test a.png",
    ],
)
def test_own_capture_waits_for_the_check(run, command):
    refused = run(command)
    assert refused.returncode == 2
    assert "screens.mjs check" in refused.stderr
    assert run(CHECK).returncode == 0
    assert run(command).returncode == 0


def test_a_check_counts_for_its_own_session_only(run):
    run(CHECK, session="other")
    assert run("node shoot.mjs").returncode == 2


def test_an_old_check_does_not_count(run, tmp_path):
    stamp = tmp_path / "guard/sessions/s1.picture-check"
    stamp.parent.mkdir(parents=True)
    stamp.write_text("1000")
    assert run("node shoot.mjs").returncode == 2


@pytest.mark.parametrize(
    "command",
    [
        "node sums.mjs",
        "node mock.mjs",
        "cat shoot.mjs",
        "grep -rn '.screenshot(' .",
        f"cat > new.mjs <<'EOF'\n{SHOT}\nEOF",
        f"node {REPO}/scripts/qa/discovery-sweep.mjs --routes /join",
        "git commit -m 'page.screenshot(x) in node'",
    ],
)
def test_other_commands_run(run, command):
    assert run(command).returncode == 0


@pytest.mark.parametrize("raw", ["", "not json", "[]", '{"tool_input": null}'])
def test_unreadable_payload_never_blocks(run, raw):
    assert run("", raw=raw).returncode == 0


def test_the_hook_is_wired():
    settings = json.loads((REPO / ".claude/settings.json").read_text(encoding="utf-8"))
    commands = [
        h["command"]
        for group in settings["hooks"]["PreToolUse"]
        if group.get("matcher") == "Bash"
        for h in group["hooks"]
    ]
    assert any("picture_guard.py" in c for c in commands)
