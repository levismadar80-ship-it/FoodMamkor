#!/usr/bin/env python3
"""
Module:   token_guard (MEH-4467, Sapir 09/12/2026 decision card «1+2+3»)
Purpose:  Hold two of Sapir's token-saving rules outside the model, on every
          matching tool call:
            bash   PreToolUse on Bash. Blocks (exit 2) a foreground command that
                   waits instead of ending the turn: a `sleep` longer than
                   MAX_SLEEP_S, `gh run watch`, `gh pr checks --watch`, `watch`,
                   and any loop that polls CI (a while/until/for with `sleep`
                   and a GitHub runs/checks/status read), and the 4th read of
                   CI state by one session within 10 minutes (each read is a
                   model turn that re-sends the context). The way to wait is to
                   end the turn (send_later, a PR subscription, a background
                   task's own exit notice).
            agent  PreToolUse on Agent/Task. Never blocks. Records which model
                   each subagent was started on, so the weekly report can show
                   where the tokens went.
          Every decision is one line in the shared audit log (the same files
          agent_guardrails.py writes), which scripts/usage/thread_usage_report.py
          reads.
Escape:   `# wait-ok: <reason>` anywhere in the command lets it run and logs
          the reason (same convention as `guard-ok:` in scripts/checks/).
          A command run with run_in_background is not a wait in the turn and
          is never blocked.
Touches:  $AGENT_GUARD_DIR/audit/<YYYY-MM-DD>.jsonl and
          $AGENT_GUARD_DIR/sessions/<id>.ci-reads (default
          /mnt/project-files/agent-guardrails, else ~/.claude/agent-guardrails).
Does NOT: judge whether a wait was needed. It bounds slips, not intent; a
          `sleep 50` repeated by hand three times in a row passes. Fail-open:
          an unreadable payload or a crash allows the call (a broken guard must
          not stop work that has nothing to do with waiting).
Related:  .claude/settings.json (hook entries) · .claude/hooks/agent_guardrails.py
          (shares the audit format) · tests/test_token_guard.py ·
          docs/STANDING_RULES.md «Token efficiency»
"""

from __future__ import annotations

import datetime as _dt
import json
import os
import re
import sys
from pathlib import Path

MAX_SLEEP_S = 60
# Repeated CI-status reads across tool calls are the costly pattern: each one
# is a model turn that re-sends the whole context. The 4th read of CI state by
# one session within the window is refused.
MAX_CI_READS = 3
CI_READ_WINDOW_S = 600

_UNIT = {"": 1, "s": 1, "m": 60, "h": 3600, "d": 86400}
_SLEEP = re.compile(r"(?:^|[\s;&|(`])sleep\s+((?:[0-9]*\.?[0-9]+[smhd]?\s*)+)")
_SLEEP_PART = re.compile(r"([0-9]*\.?[0-9]+)([smhd]?)")
_WATCHERS = [
    ("gh-run-watch", re.compile(r"\bgh\s+run\s+watch\b")),
    ("gh-pr-checks-watch", re.compile(r"\bgh\s+pr\s+checks\b[^\n;&|]*--watch")),
    ("watch", re.compile(r"(?:^|[\s;&|(])watch\s+(?:-[a-zA-Z]+\s+\S+\s+)*\S")),
]
_LOOP = re.compile(r"(?:^|[\s;&|(])(?:while|until|for)\s")
# A read of CI state: GitHub runs / jobs / checks / commit status, or gh's
# own views of them. A wait for a local server (`until curl localhost:8000/status`)
# is not CI and stays allowed.
_CI_READ = re.compile(
    r"repos/\S*(?:actions/runs|actions/jobs|check-runs|check-suites|/status|/statuses)"
    r"|\bgh\s+run\s+(?:view|list)\b|\bgh\s+pr\s+(?:checks|view)\b"
)
_ESCAPE = re.compile(r"#\s*wait-ok:\s*(\S.*)")

HOW_TO_WAIT = (
    "Sapir's rule (02/12, 08/12, enforced 09/12): never wait inside a turn. "
    "End the turn and let something wake you: send_later at the time the run "
    "should finish, subscribe_pr_activity for a PR, or run the command with "
    "run_in_background and end the turn (its exit wakes you). One CI check at "
    "the expected finish, not a loop. If this wait really is needed, add "
    "`# wait-ok: <reason>` to the command; the reason is logged."
)


def guard_dir() -> Path:
    env = os.environ.get("AGENT_GUARD_DIR")
    if env:
        return Path(env)
    shared = Path("/mnt/project-files")
    if shared.is_dir():
        return shared / "agent-guardrails"
    return Path.home() / ".claude" / "agent-guardrails"


def _now() -> _dt.datetime:
    return _dt.datetime.now(_dt.timezone.utc)


def sleep_seconds(cmd: str) -> list[float]:
    """Every `sleep` in the command, in seconds (`sleep 1m 30s` = 90)."""
    out = []
    for m in _SLEEP.finditer(cmd):
        total = 0.0
        for num, unit in _SLEEP_PART.findall(m.group(1)):
            total += float(num) * _UNIT[unit]
        out.append(total)
    return out


def bash_findings(cmd: str) -> list[str]:
    """Why this command is a wait in the turn; empty = allowed."""
    found = []
    longest = max(sleep_seconds(cmd), default=0)
    if longest > MAX_SLEEP_S:
        found.append(f"sleep of {longest:g} s (over {MAX_SLEEP_S} s)")
    for rule, rx in _WATCHERS:
        if rx.search(cmd):
            found.append(f"{rule}: a watcher that holds the turn until CI ends")
    if _LOOP.search(cmd) and re.search(r"\bsleep\b", cmd) and _CI_READ.search(cmd):
        found.append("a loop that polls CI state with sleep")
    return found


def _ci_reads_file(sid: str) -> Path:
    return (
        guard_dir()
        / "sessions"
        / (re.sub(r"[^A-Za-z0-9_-]", "_", sid)[:80] + ".ci-reads")
    )


def too_many_ci_reads(sid: str, now: float) -> int:
    """Record one CI read; return how many happened in the window before it."""
    f = _ci_reads_file(sid or "unknown")
    try:
        prev = [float(x) for x in f.read_text().split()] if f.exists() else []
    except (OSError, ValueError):
        prev = []
    recent = [t for t in prev if now - t < CI_READ_WINDOW_S]
    try:
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(" ".join(str(t) for t in [*recent, now]))
    except OSError:
        pass
    return len(recent)


def _audit(payload: dict, decision: str, reason: str, summary: str) -> None:
    try:
        d = guard_dir() / "audit"
        d.mkdir(parents=True, exist_ok=True)
        line = {
            "ts": _now().isoformat(timespec="seconds"),
            "session": payload.get("session_id", ""),
            "event": payload.get("hook_event_name", "PreToolUse"),
            "tool": payload.get("tool_name", ""),
            "decision": decision,
            "reason": reason,
            "summary": summary[:300],
        }
        with open(
            d / (_now().strftime("%Y-%m-%d") + ".jsonl"), "a", encoding="utf-8"
        ) as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")
    except OSError:
        pass  # logging never blocks work


def cmd_bash(payload: dict) -> int:
    ti = payload.get("tool_input") or {}
    cmd = str(ti.get("command", ""))
    if not cmd or ti.get("run_in_background"):
        return 0
    found = bash_findings(cmd)
    if not found and _CI_READ.search(cmd):
        before = too_many_ci_reads(
            str(payload.get("session_id", "")), _now().timestamp()
        )
        if before >= MAX_CI_READS:
            found.append(
                f"CI state read {before + 1} times in {CI_READ_WINDOW_S // 60} min "
                "(each read is a full model turn)"
            )
    if not found:
        return 0
    esc = _ESCAPE.search(cmd)
    if esc:
        _audit(payload, "allow", "wait-ok", esc.group(1).strip())
        return 0
    _audit(payload, "block", "wait-gate", "; ".join(found) + " | " + cmd[:200])
    print("Blocked by token_guard: " + "; ".join(found) + ".", file=sys.stderr)
    print(HOW_TO_WAIT, file=sys.stderr)
    return 2


def cmd_agent(payload: dict) -> int:
    ti = payload.get("tool_input") or {}
    model = ti.get("model") or "(default)"
    kind = ti.get("subagent_type") or "general-purpose"
    _audit(payload, "ran", "subagent", f"model={model} type={kind}")
    return 0


def main(argv: list[str]) -> int:
    if not argv or argv[0] not in ("bash", "agent"):
        print(__doc__)
        return 0
    try:
        payload = json.loads(sys.stdin.read())
        if not isinstance(payload, dict):
            return 0
        return {"bash": cmd_bash, "agent": cmd_agent}[argv[0]](payload)
    except Exception:  # noqa: BLE001 — fail-open, see the header
        return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
