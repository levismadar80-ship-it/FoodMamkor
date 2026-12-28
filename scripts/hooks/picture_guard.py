"""
Module:   picture_guard (MEH-4467, Sapir 28/12/2026: «את הצילומים אני רוצה שהדברים
          יאכפו מעבר לזיכרון», «אין בעיה לעשות שינוי בהגדרות»)
Purpose:  PreToolUse on Bash. Before a session takes its first page picture with a
          script of its own, it sees which pages already have a current one. The
          hook runs `node scripts/qa/screens.mjs check` itself, stops the command
          once (exit 2) and names the pictures that exist (MAX_LISTED at most). The
          next captures of that session run for WINDOW_S.
Allowed:  everything, when the check fails or finds no current picture: there is
          nothing to reuse, and the one stop is not used up. Scripts tracked by git, and a drawing the session made
          (`setContent(` with no web address), are not page pictures.
Why once: which command takes a picture is a guess from its text. Two versions
          that read the shell exactly both stopped ordinary commands, so a wrong
          guess here costs one retry and never blocks work.
Does NOT: stop a session that saw the list and captures the same page anyway; see
          a picture taken through Chrome, or by a script that imports or starts
          the one with the capture. It says a picture exists, not that anyone read
          it. Fail-open: with no node, a guard folder it cannot write to, or a
          crash, the command runs. A check slower than CHECK_S stops the command
          once too, and asks for the check by hand.
Reuses:   token_guard.py beside it (guard folder, audit line).
Touches:  $AGENT_GUARD_DIR/sessions/<id>.picture-check and the audit log.
Related:  .claude/settings.json (hook entry) · scripts/qa/screens.mjs ·
          tests/test_picture_guard.py · docs/STANDING_RULES.md
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import token_guard

WINDOW_S = 2 * 3600
CHECK_S = 6
MAX_COMMAND = 200_000
MAX_NAMES = 20
MAX_LISTED = 40

_LIBRARY = re.compile(r"playwright|puppeteer", re.IGNORECASE)
_RUNNER = re.compile(
    r"\b(?:node|tsx|python3?|bun|deno|uv[ \t]+run)\b|\./"
    r"|(?:^|[;&|\n])[ \t]{0,20}[\w./~-]{1,300}\.(?:mjs|js|ts|py)\b"
)
_CLI = re.compile(r"\bplaywright(?:@[\w.-]{1,40})?[ \t]+screenshot\b")
_SCRIPT = re.compile(r"[\w./~${}-]{1,300}\.(?:mjs|cjs|jsx?|tsx?|mts|py)\b")
_FOLDER = re.compile(r"\b(?:cd|pushd)[ \t]+['\"]?([\w./~-]{1,300})")
_ASSIGN = re.compile(r"(?:^|[\s;&])(\w{1,40})=['\"]?([\w./~-]{1,300})")
_VAR = re.compile(r"\$\{?(\w{1,40})\}?")
_WEB = re.compile(r"https?://(?!www\.w3\.org/)|localhost|\.env\b")


def is_page_shot(code: str) -> bool:
    if ".screenshot(" not in code or not _LIBRARY.search(code):
        return False
    return "setContent(" not in code or bool(_WEB.search(code))


def _tracked(path: Path) -> bool:
    res = subprocess.run(
        ["git", "-C", str(path.parent), "ls-files", "--error-unmatch", path.name],
        capture_output=True,
        timeout=2,
        check=False,
    )
    return res.returncode == 0


def takes_picture(text: str, cwd: str) -> bool:
    """A guess from the text: the CLI, code in the command, or a script it names."""
    if _CLI.search(text):
        return True
    if not _RUNNER.search(text):
        return False
    if is_page_shot(text):
        return True
    known = {"PWD": cwd or ".", **dict(_ASSIGN.findall(text))}
    folders = [Path(cwd or ".")]
    folders += [
        folders[0] / Path(f).expanduser() for f in _FOLDER.findall(text)[:MAX_NAMES]
    ]
    for found in list(dict.fromkeys(_SCRIPT.findall(text)))[:MAX_NAMES]:
        name = _VAR.sub(lambda m: known.get(m.group(1), m.group(0)), found)
        for path in {folder / Path(name).expanduser() for folder in folders}:
            if (
                path.is_file()
                and is_page_shot(path.read_text(encoding="utf-8", errors="replace"))
                and not _tracked(path)
            ):
                return True
    return False


def current_pictures() -> list[str]:
    """The CURRENT lines of screens.mjs: page, width, whose view, when, file."""
    root = Path(
        os.environ.get("CLAUDE_PROJECT_DIR") or Path(__file__).resolve().parents[2]
    )
    try:
        res = subprocess.run(
            ["node", str(root / "scripts/qa/screens.mjs"), "check"],
            capture_output=True,
            text=True,
            timeout=CHECK_S,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return [
            f"The check needs more than {CHECK_S} seconds here: run it yourself for your pages."
        ]
    if res.returncode != 0:
        return []
    return [line for line in res.stdout.splitlines() if line.startswith("CURRENT")]


def _stamp(sid: str) -> Path:
    name = re.sub(r"[^A-Za-z0-9_-]", "_", sid or "unknown")[:80]
    return token_guard.guard_dir() / "sessions" / f"{name}.picture-check"


def stopped_lately(stamp: Path, now: float) -> bool:
    try:
        return now - float(stamp.read_text()) < WINDOW_S
    except (FileNotFoundError, ValueError):
        return False


def written_down(stamp: Path, now: float) -> bool:
    """A stop that cannot be recorded would come back for ever, so it is not made."""
    stamp.parent.mkdir(parents=True, exist_ok=True)
    stamp.write_text(str(now))
    return stamp.read_text() == str(now)


def guard(payload: dict) -> int:
    text = str((payload.get("tool_input") or {}).get("command", ""))
    if (
        not text
        or len(text) > MAX_COMMAND
        or not takes_picture(text, str(payload.get("cwd") or ""))
    ):
        return 0
    stamp = _stamp(str(payload.get("session_id", "")))
    now = token_guard._now().timestamp()
    if stopped_lately(stamp, now):
        return 0
    pictures = current_pictures()
    if not pictures or not written_down(stamp, now):
        return 0
    token_guard._audit(payload, "block", "picture-gate", text[:200])
    print(
        "Stopped once by picture_guard: some pages already have a current picture "
        "(Sapir's rule, 28/12: reuse it, do not take it again).",
        *pictures[:MAX_LISTED],
        f"{min(len(pictures), MAX_LISTED)} of {len(pictures)} shown. For your pages: "
        "node scripts/qa/screens.mjs check --routes /page,/other",
        "Your page has one: open its file. It has none, or this command takes no "
        "page picture: run the same command again, it will pass.",
        sep="\n",
        file=sys.stderr,
    )
    return 2


def main() -> int:
    try:
        payload = json.loads(sys.stdin.read())
        return guard(payload) if isinstance(payload, dict) else 0
    except Exception:  # noqa: BLE001 — fail-open, see the header
        return 0


if __name__ == "__main__":
    sys.exit(main())
