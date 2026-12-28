"""
Module:   picture_guard (MEH-4467, Sapir 28/12/2026: «את הצילומים אני רוצה שהדברים
          יאכפו מעבר לזיכרון», «אין בעיה לעשות שינוי בהגדרות»)
Purpose:  PreToolUse on Bash. A session that takes page pictures with a script of
          its own must first ask which pages already have a current picture:
              node scripts/qa/screens.mjs check [--routes /a,/b]
          Without that check in the last CHECK_WINDOW_S, the capture is refused
          (exit 2) and the refusal names the command to run. After it, the
          capture runs: the check has said which pages need a new picture.
What is a capture: node, python, tsx or playwright running code that calls
          `.screenshot(` or `captureScreenshot`: inline, from a heredoc, or in a
          script file that git does not track. `playwright screenshot` counts too.
Allowed:  scripts tracked by git (discovery-sweep.mjs asks for itself; the CI
          scripts have their own rules), and a drawing the session made
          (`setContent(` or `file://`, with no web address in it).
Does NOT: compare what is captured with what the check answered, see a
          screenshot taken through Chrome or any tool that is not Bash, or follow
          a script that starts another script. It holds the order, not intent.
          Fail-open: a payload it cannot read, or a crash, lets the command run.
Reuses:   token_guard.py beside it (guard folder, audit line).
Touches:  $AGENT_GUARD_DIR/sessions/<id>.picture-check and the audit log.
Related:  .claude/settings.json (hook entry) · scripts/qa/screens.mjs ·
          tests/test_picture_guard.py · docs/STANDING_RULES.md
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import token_guard

CHECK_WINDOW_S = 2 * 3600

_SHOT = re.compile(r"\.screenshot\s*\(|captureScreenshot")
_CLI_SHOT = re.compile(r"\bplaywright\s+screenshot\b")
_CHECK = re.compile(r"\bscreens\.mjs['\"]?\s+check\b")
# A runner as the first word of a simple command (after assignments or a wrapper).
_RUNNER = re.compile(
    r"(?:^|[;&|(\n]|\bthen\b|\bdo\b)\s*(?:\w+=\S*\s+)*(?:timeout\s+\S+\s+|nohup\s+|xvfb-run\s+(?:-\S+\s+)*|npx\s+(?:-\S+\s+)*)*"
    r"(?:\S*/)?(?:node|python3?|tsx|playwright)\b(?P<args>[^\n;|&]*)"
)
_INLINE = re.compile(
    r"(?:^|\s)(?:-e|-p|-c|--eval|--print|--input-type=\S+)(?:[\s=]|$)|<<|(?:^|\s)-(?:\s|$)"
)
_SCRIPT = re.compile(r"[^\s'\"<>=]+\.(?:mjs|cjs|js|jsx|ts|tsx|mts|py)\b")
_CD = re.compile(r"(?:^|[;&|(\n])\s*cd\s+['\"]?([^\s'\";&|)]+)")

HOW = (
    "Sapir's rule (28/12): look for a current picture before taking one. Run "
    "`node scripts/qa/screens.mjs check --routes /page,/other` first. A page it "
    "lists with a picture: open that picture. A page it says needs a new one: "
    "take it with `node scripts/qa/discovery-sweep.mjs`, or run this command again."
)


def _drawing(code: str) -> bool:
    """A picture of something the session drew, not of a page of the site."""
    own = "setContent(" in code or "file://" in code
    return own and not re.search(r"https?://|localhost", code)


def _is_page_shot(code: str) -> bool:
    return bool(_SHOT.search(code)) and not _drawing(code)


def _tracked(path: Path) -> bool:
    res = subprocess.run(
        ["git", "-C", str(path.parent), "ls-files", "--error-unmatch", path.name],
        capture_output=True,
        timeout=5,
        check=False,
    )
    return res.returncode == 0


def takes_picture(cmd: str, cwd: str) -> bool:
    """True when the command runs the session's own code that shoots a page."""
    if _CLI_SHOT.search(cmd):
        return True
    folders = [Path(cwd or ".")]
    for target in _CD.findall(cmd):
        folders.append(folders[-1] / Path(target).expanduser())
    for run in _RUNNER.finditer(cmd):
        args = run.group("args")
        if _INLINE.search(args) and _is_page_shot(cmd):
            return True
        for name in _SCRIPT.findall(args):
            # Written and run in one command: the code is in the command itself.
            if re.search(r">\s*['\"]?" + re.escape(name), cmd) and _is_page_shot(cmd):
                return True
            for folder in folders:
                path = folder / name
                if not path.is_file():
                    continue
                code = path.read_text(encoding="utf-8", errors="replace")
                if _is_page_shot(code) and not _tracked(path):
                    return True
    return False


def _stamp(sid: str) -> Path:
    name = re.sub(r"[^A-Za-z0-9_-]", "_", sid or "unknown")[:80]
    return token_guard.guard_dir() / "sessions" / f"{name}.picture-check"


def checked_lately(sid: str, now: float) -> bool:
    try:
        return now - float(_stamp(sid).read_text()) < CHECK_WINDOW_S
    except (OSError, ValueError):
        return False


def guard(payload: dict) -> int:
    cmd = str((payload.get("tool_input") or {}).get("command", ""))
    sid = str(payload.get("session_id", ""))
    now = token_guard._now().timestamp()
    if _CHECK.search(cmd):
        stamp = _stamp(sid)
        stamp.parent.mkdir(parents=True, exist_ok=True)
        stamp.write_text(str(now))
        return 0
    if not cmd or not takes_picture(cmd, str(payload.get("cwd") or "")):
        return 0
    if checked_lately(sid, now):
        token_guard._audit(payload, "allow", "picture-checked", cmd[:200])
        return 0
    token_guard._audit(payload, "block", "picture-gate", cmd[:200])
    print(
        "Blocked by picture_guard: a page picture with no check for an existing one.",
        file=sys.stderr,
    )
    print(HOW, file=sys.stderr)
    return 2


def main() -> int:
    try:
        payload = json.loads(sys.stdin.read())
        return guard(payload) if isinstance(payload, dict) else 0
    except Exception:  # noqa: BLE001 — fail-open, see the header
        return 0


if __name__ == "__main__":
    sys.exit(main())
