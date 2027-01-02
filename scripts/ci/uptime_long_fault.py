#!/usr/bin/env python3
"""
Module:   uptime_long_fault
Purpose:  One mention, so one GitHub email, to Sapir when a part of production
          has been failing for over an hour. The uptime issue alone reached
          nobody: on 1/1/2027 the AI credit was used up for 21 hours and 86
          comments, and no one was told.
Touches:  The open uptime issue of .github/workflows/uptime.yml, through `gh`:
          its body, and at most one comment a tick.
Does NOT: open, reopen or close the issue (the workflow does), and never
          touches the Cloudflare Worker's issue. That one covers the same parts
          and is written with the owner's own token, and GitHub does not notify
          a person about what their own account wrote.
Why it counts parts and not issues: all the checks share one issue, and one
          fault can hold it open for days. Marking the issue as told would hide
          the site going down on the second day.
Why a quiet tick edits the body: a mention subscribes her to the issue, and
          from then on every comment would be one more email.
Usage:    python scripts/ci/uptime_long_fault.py <issue number> <down file>
          The down file has one line per failing check: name<TAB>reason.
History:  MEH-4467.
"""

import json
import os
import re
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

LONG = timedelta(minutes=60)
OWNER = os.environ.get("ALERT_ASSIGNEE", "levismadar80-ship-it")
ISRAEL = ZoneInfo("Asia/Jerusalem")
STATE = re.compile(r"^<!-- parts (.*) -->$", re.MULTILINE)
LAST_SEEN = re.compile(r"^Last seen failing .*$", re.MULTILINE)

# {part: {"since": ISO time, "told": bool}}
State = dict[str, dict[str, object]]


def read_state(body: str) -> State:
    """The state line of an issue body; empty when there is none (an issue from
    before this script) or when someone edited it into something unreadable."""
    found = STATE.search(body)
    if not found:
        return {}
    try:
        state = json.loads(found.group(1))
        for part in state.values():
            datetime.fromisoformat(part["since"])
            part["told"] = bool(part["told"])
    except (ValueError, KeyError, TypeError, AttributeError):
        return {}
    return state


def next_state(
    before: State, down: list[str], now: datetime
) -> tuple[State, list[str]]:
    """The state after this tick, and the parts to tell her about now. A part
    that answers again leaves the state, so its next fault is a new one."""
    after: State = {}
    tell = []
    for name in down:
        part = dict(before.get(name) or {"since": now.isoformat(), "told": False})
        since = datetime.fromisoformat(str(part["since"]))
        if not part["told"] and now - since >= LONG:
            tell.append(name)
            part["told"] = True
        after[name] = part
    return after, tell


def new_body(body: str, state: State, now: datetime, run_url: str) -> str:
    kept = LAST_SEEN.sub("", STATE.sub("", body)).rstrip()
    seen = f"Last seen failing {now:%Y-%m-%dT%H:%M:%SZ}: {', '.join(state)} {run_url}"
    return f"{kept}\n\n{seen.rstrip()}\n\n<!-- parts {json.dumps(state)} -->"


def message(
    tell: list[str], state: State, reasons: dict[str, str], run_url: str
) -> str:
    lines = []
    for name in tell:
        since = datetime.fromisoformat(str(state[name]["since"])).astimezone(ISRAEL)
        # The reason is a server's answer: kept inside a code span, one line.
        why = reasons[name].replace("`", "'")
        lines.append(
            f"- **{name}**, seen failing since {since:%d/%m %H:%M} (Israel time): `{why}`"
        )
    return (
        f"@{OWNER} production has been failing for over an hour:\n\n"
        + "\n".join(lines)
        + "\n\nThis is the only message about it. The issue closes by itself when"
        + f" everything answers again. {run_url}"
    )


def gh(*args: str) -> str:
    return subprocess.run(
        ["gh", *args], check=True, stdout=subprocess.PIPE, text=True
    ).stdout


def main(issue: str, down_file: str, now: datetime | None = None) -> int:
    now = (now or datetime.now(UTC)).replace(microsecond=0)
    run_url = os.environ.get("RUN_URL", "")
    reasons: dict[str, str] = {}
    for line in (
        Path(down_file).read_text(encoding="utf-8", errors="replace").splitlines()
    ):
        name, _, why = line.partition("\t")
        if name:
            reasons[name] = why[:200] or "no answer"
    body = json.loads(gh("issue", "view", issue, "--json", "body"))["body"] or ""
    state, tell = next_state(read_state(body), list(reasons), now)
    # The mark is saved first. If the comment then fails, the run goes red and
    # the mark is taken back; the other order could email on every tick.
    gh("issue", "edit", issue, "--body", new_body(body, state, now, run_url))
    if tell:
        try:
            gh(
                "issue",
                "comment",
                issue,
                "--body",
                message(tell, state, reasons, run_url),
            )
        except subprocess.CalledProcessError:
            for name in tell:
                state[name]["told"] = False
            gh("issue", "edit", issue, "--body", new_body(body, state, now, run_url))
            raise
    print(
        f"#{issue}: failing {', '.join(state) or 'nothing'}; told now: {', '.join(tell) or 'nobody'}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
