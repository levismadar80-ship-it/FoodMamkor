"""
Module:   test_picture_guard (MEH-4467)
Purpose:  Runs the real scripts/hooks/picture_guard.py as a subprocess with
          hook-shaped JSON and the real screens.mjs over a small picture store:
          the first page capture of a session is stopped once and told which
          pictures exist; with none to reuse, nothing is stopped.
Touches:  a tmp AGENT_GUARD_DIR, a tmp SCREENS_DIR and tmp scripts only.
Related:  scripts/hooks/picture_guard.py · scripts/qa/screens.mjs
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
GUARD = Path(os.environ.get("PICTURE_GUARD", REPO / "scripts/hooks/picture_guard.py"))
SHOT = (
    "import { chromium } from 'playwright';\n"
    "await page.goto('https://example.test/join'); await page.screenshot({ path: 'a.png' });"
)
PY_SHOT = (
    "from playwright.sync_api import sync_playwright\n"
    "page.goto('https://example.test')\npage.screenshot(path='a.png')"
)
DRAWING = (
    "import { chromium } from 'playwright';\n"
    "await page.setContent('<svg xmlns=\"http://www.w3.org/2000/svg\">'); await page.screenshot({});"
)


def _git(*args: str, index: Path | None = None) -> str:
    return subprocess.run(
        ["git", "-C", str(REPO), *args],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ, **({"GIT_INDEX_FILE": str(index)} if index else {})},
    ).stdout.strip()


@pytest.fixture(scope="module")
def checkout(tmp_path_factory):
    """The checkout as it is now, open edits included, as a commit and its index.

    A picture of HEAD is stale as soon as a shared file has an open edit, so these
    tests failed on every machine in the middle of a change. The copy of the index
    keeps the real one and the branch as they are.
    """
    index = tmp_path_factory.mktemp("git") / "index"
    shutil.copy(REPO / _git("rev-parse", "--git-path", "index"), index)
    _git("add", "-u", index=index)
    _git("add", "-A", "frontend", index=index)
    tree = _git("write-tree", index=index)
    who = ["-c", "user.name=test", "-c", "user.email=test@example.test"]
    return _git(*who, "commit-tree", tree, "-p", "HEAD", "-m", "open edits"), index


def _save_picture(store: Path, commit: str) -> None:
    """One current picture of the contact page on a phone, as `screens.mjs save` leaves it."""
    row = {
        "route": "/contact",
        "width": "390",
        "viewer": "guest",
        "data": "local demo",
        "commit": commit,
        "taken": datetime.now(timezone.utc).isoformat(),
        "file": "contact.jpg",
    }
    folder = store / "2026-12-28-x"
    folder.mkdir(parents=True)
    (folder / "contact.jpg").write_bytes(b"\xff\xd8\xff" + b"x" * 16 + b"\xff\xd9")
    (folder / "index.tsv").write_text(
        "\t".join(row) + "\n" + "\t".join(row.values()) + "\n"
    )


@pytest.fixture
def run(tmp_path, checkout):
    commit, index = checkout
    for name, code in {
        "shoot.mjs": SHOT,
        "shoot.py": PY_SHOT,
        "mock.mjs": DRAWING,
        "sums.mjs": "console.log(1 + 1)",
    }.items():
        (tmp_path / name).write_text(code)
    _save_picture(tmp_path / "screens", commit)

    def _run(command, session="s1", raw=None, **env):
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
            env={
                **os.environ,
                "AGENT_GUARD_DIR": str(tmp_path / "guard"),
                "SCREENS_DIR": str(tmp_path / "screens"),
                "CLAUDE_PROJECT_DIR": str(REPO),
                "GIT_INDEX_FILE": str(index),
                **env,
            },
            check=False,
        )

    return _run


@pytest.mark.parametrize(
    "command",
    [
        "node shoot.mjs",
        "cd . && BASE=x timeout 90 node shoot.mjs --wide",
        "S=.; node $S/shoot.mjs",
        'export D=.\nnode "${D}/shoot.mjs" | tail -3',
        "./shoot.mjs",
        'node "$PWD/shoot.mjs"',
        "uv run shoot.py",
        'out="$(node shoot.mjs)"',
        "uv run python shoot.py",
        f'node -e "{SHOT}"',
        f"cat > new.mjs <<'EOF'\n{SHOT}\nEOF\nnode new.mjs",
        f"python3 - <<'EOF'\n{PY_SHOT}\nEOF",
        "npx playwright screenshot https://example.test a.png",
        "npx playwright@1.50 screenshot https://example.test a.png",
        "python -m playwright screenshot https://example.test a.png",
    ],
)
def test_the_first_capture_is_stopped_once_with_the_pictures_there_are(
    run, tmp_path, command
):
    stopped = run(command)
    assert stopped.returncode == 2
    assert str(tmp_path / "screens/2026-12-28-x/contact.jpg") in stopped.stderr
    assert run(command).returncode == 0
    assert run("node shoot.mjs", session="other").returncode == 2


def test_nothing_is_stopped_when_there_is_no_picture_to_reuse(run, tmp_path):
    assert run("node shoot.mjs", SCREENS_DIR=str(tmp_path / "none")).returncode == 0
    assert run("node shoot.mjs").returncode == 2, (
        "an empty store must not use up the one stop"
    )


def test_an_absolute_path_is_a_capture_too(run, tmp_path):
    assert run(f"{tmp_path}/shoot.mjs").returncode == 2


@pytest.mark.parametrize(
    ("check", "code"),
    [
        ("console.log('CURRENT  /contact 390  a.jpg'); process.exit(1)", 0),
        ("setTimeout(() => {}, 60000)", 2),
    ],
    ids=["fails", "never answers"],
)
def test_a_check_with_no_answer(run, tmp_path, check, code):
    tool = tmp_path / "repo/scripts/qa/screens.mjs"
    tool.parent.mkdir(parents=True)
    tool.write_text(check)
    fake = {"CLAUDE_PROJECT_DIR": str(tmp_path / "repo")}
    assert run("node shoot.mjs", **fake).returncode == code
    assert run("node shoot.mjs", **fake).returncode == 0


@pytest.mark.parametrize(
    "command",
    [
        "node sums.mjs",
        "node mock.mjs",
        "cat shoot.mjs",
        "grep -rn '.screenshot(' .",
        "git commit -m 'page.screenshot(x) with playwright'",
        "npx playwright test",
        "echo 'unbalanced",
        f"node {REPO}/scripts/qa/discovery-sweep.mjs --routes /join",
    ],
)
def test_other_commands_run(run, command):
    assert run(command).returncode == 0


def test_the_list_is_shown_again_after_the_window(run, tmp_path):
    stamp = tmp_path / "guard/sessions/s1.picture-check"
    stamp.parent.mkdir(parents=True)
    stamp.write_text("1000")
    assert run("node shoot.mjs").returncode == 2
    assert run("node shoot.mjs").returncode == 0


def test_a_stop_that_cannot_be_written_down_never_happens(run, tmp_path):
    (tmp_path / "guard").write_text("a file")
    assert run("node shoot.mjs").returncode == 0


@pytest.mark.parametrize("raw", ["", "not json", "[]", '{"tool_input": null}'])
def test_unreadable_payload_never_blocks(run, raw):
    assert run("", raw=raw).returncode == 0


@pytest.mark.parametrize(
    "command",
    [
        "node " + "A" * 190_000,
        "node " + "a=$a$a;" * 27_000,
        "node; a=" + "x" * 300 + ";" + "$a" * 90_000,
        "node " + "cd x;" * 38_000,
        "node " + "a/" * 95_000,
        "node shoot.mjs;" * 12_000,
        "playwright " * 17_000,
    ],
    ids=[
        "long word",
        "variables",
        "long value",
        "folders",
        "path",
        "same script",
        "library name",
    ],
)
def test_a_long_command_is_read_fast(run, tmp_path, command):
    started = time.monotonic()
    run(command, SCREENS_DIR=str(tmp_path / "none"))
    assert time.monotonic() - started < 5


def test_the_hook_is_wired():
    settings = json.loads((REPO / ".claude/settings.json").read_text(encoding="utf-8"))
    commands = [
        h["command"]
        for group in settings["hooks"]["PreToolUse"]
        if group.get("matcher") == "Bash"
        for h in group["hooks"]
    ]
    assert any("picture_guard.py" in c for c in commands)
