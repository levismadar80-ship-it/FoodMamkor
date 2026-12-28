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
Reuses:   guard_dir() and redact() from .claude/hooks/agent_guardrails.py.
Touches:  $AGENT_GUARD_DIR/audit/<YYYY-MM-DD>.jsonl and
          $AGENT_GUARD_DIR/sessions/<id>.ci-reads (default
          /mnt/project-files/agent-guardrails, else ~/.claude/agent-guardrails).
Does NOT: judge whether a wait was needed. It bounds slips, not intent: a
          `sleep 50` in three separate calls, `python3 -c "time.sleep(600)"`
          or `timeout 600 tail -f` pass, and CI read through a GitHub MCP
          tool (not Bash) is neither counted nor blocked. Quoted text and
          heredoc bodies are not read (a commit message may say `sleep 300`). Fail-open:
          an unreadable payload or a crash allows the call (a broken guard must
          not stop work that has nothing to do with waiting).
Related:  .claude/settings.json (hook entries) · .claude/hooks/agent_guardrails.py
          (shares the audit format) · tests/test_token_guard.py ·
          docs/STANDING_RULES.md «Token efficiency»
"""

from __future__ import annotations

import datetime as _dt
import importlib.util
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

MAX_SLEEP_S = 60
# In a loop, a literal sleep this long is a poll; a short or computed back-off
# (a git push retry) is not, unless the loop reads GitHub.
LOOP_SLEEP_S = 20
# Repeated CI-status reads across tool calls are the costly pattern: each one
# is a model turn that re-sends the whole context. The 4th read of CI state by
# one session within the window is refused.
MAX_CI_READS = 3
CI_READ_WINDOW_S = 600

_UNIT = {"": 1, "s": 1, "m": 60, "h": 3600, "d": 86400}
_LITERAL = re.compile(r"^([0-9]*\.?[0-9]+)([smhd]?)$")
_HEREDOC = re.compile(
    r"<<-?\s*(['\"]?)(\w+)\1[^\n]*\n.*?\n[ \t]*\2[ \t]*(?:\n|$)", re.DOTALL
)
_QUOTED = re.compile(r"'[^']*'|\"(?:\\.|[^\"\\])*\"")
_COMMENT = re.compile(r"(?:^|(?<=\s))#[^\n]*")
_SPLIT = re.compile(r"&&|\|\||[;|&\n(){}`]")
_PREFIX = {"do", "then", "else", "elif", "!", "time", "exec", "command", "nohup"}
_LOOP_WORDS = {"while", "until", "for"}
_GITHUB_CI = re.compile(
    r"repos/\S*(?:actions/runs|actions/jobs|check-runs|check-suites|/status\b|/statuses)"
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


def _load_guardrails():
    """agent_guardrails.py owns guard_dir() and redact(); reuse them."""
    path = Path(__file__).resolve().parents[2] / ".claude/hooks/agent_guardrails.py"
    try:
        spec = importlib.util.spec_from_file_location("agent_guardrails", path)
        mod = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
        spec.loader.exec_module(mod)  # type: ignore[union-attr]
        return mod
    except Exception:  # noqa: BLE001 — fall back below
        return None


_AG = _load_guardrails()


def guard_dir() -> Path:
    if _AG is not None:
        return _AG.guard_dir()
    env = os.environ.get("AGENT_GUARD_DIR")
    return Path(env) if env else Path.home() / ".claude" / "agent-guardrails"


def redact(text: str) -> str:
    if _AG is not None:
        return _AG.redact(text)
    return re.sub(r"\S{24,}", "[REDACTED]", text)


def _now() -> _dt.datetime:
    return _dt.datetime.now(_dt.timezone.utc)


def commands(cmd: str) -> list[list[str]]:
    """The words of each simple command. Heredoc bodies, quoted strings and
    comments are dropped first; leading `do`/`then`/assignments are skipped."""
    text = _HEREDOC.sub("\n", cmd)
    text = _QUOTED.sub("''", text)
    text = _COMMENT.sub(" ", text)
    out = []
    for seg in _SPLIT.split(text):
        words = seg.split()
        while words and (
            words[0] in _PREFIX
            or words[0] in _LOOP_WORDS
            or re.match(r"^\w+=", words[0])
        ):
            if words[0] in _LOOP_WORDS:
                out.append([words[0]])  # kept as a marker; the condition follows
            words = words[1:]
        if words:
            out.append(words)
    return out


def sleeps(cmds: list[list[str]]) -> list[float | None]:
    """One entry per `sleep`: its seconds, or None when the length is computed."""
    out: list[float | None] = []
    for w in cmds:
        if w[0] != "sleep" or len(w) < 2:
            continue
        total: float | None = 0.0
        for arg in w[1:]:
            m = _LITERAL.match(arg)
            if not m or total is None:
                total = None
                break
            total += float(m.group(1)) * _UNIT[m.group(2)]
        out.append(total)
    return out


def is_ci_read(w: list[str]) -> bool:
    """A read of CI state by gh or the REST API. A PR body read and a job log
    (rules 39/40 quote one per shard) are not status polls."""
    line = " ".join(w)
    if w[0] == "gh" and len(w) > 2:
        if w[1] == "run" and w[2] in ("view", "list"):
            return not re.search(r"--log|--job", line)
        if w[1] == "pr" and w[2] == "checks":
            return True
        if w[1] == "pr" and w[2] == "view":
            return "statusCheckRollup" in line
        if w[1] == "api":
            return bool(_GITHUB_CI.search(line))
    if w[0] == "curl":
        return _calls_github_api(w) and bool(_GITHUB_CI.search(line))
    return False


def _calls_github_api(words: list[str]) -> bool:
    """A word of the command is a URL whose host is api.github.com (host, not substring)."""
    for word in words:
        url = word.strip("'\"")
        if "://" not in url:
            url = "https://" + url
        try:
            if urlparse(url).hostname == "api.github.com":
                return True
        except ValueError:
            continue
    return False


def bash_findings(cmd: str) -> list[str]:
    """Why this command is a wait in the turn; empty = allowed."""
    cmds = commands(cmd)
    in_loop = any(w[0] in _LOOP_WORDS for w in cmds)
    found = []
    sl = sleeps(cmds)
    total = sum(x for x in sl if x is not None)
    if total > MAX_SLEEP_S:
        found.append(f"sleep of {total:g} s in all (over {MAX_SLEEP_S} s)")
    elif None in sl and not in_loop:
        found.append("a sleep whose length is computed (it may be long)")
    for w in cmds:
        line = " ".join(w)
        if w[0] == "watch" or line.startswith("gh run watch"):
            found.append(f"`{line[:20]}` holds the turn until CI ends")
        elif line.startswith("gh pr checks") and "--watch" in w:
            found.append("`gh pr checks --watch` holds the turn until CI ends")
    if in_loop and sl:
        # A computed back-off (`sleep $((2 * i))` in a push retry) is not a
        # poll by itself; it is one only in a loop that reads GitHub.
        long_sleep = any(x is not None and x >= LOOP_SLEEP_S for x in sl)
        polls_github = any(
            w[0] == "gh" or (w[0] == "curl" and _calls_github_api(w))
            for w in cmds
        )
        if long_sleep or polls_github:
            found.append("a loop that waits (it polls GitHub, or sleeps 20 s or more)")
    return found


def _ci_reads_file(sid: str) -> Path:
    name = re.sub(r"[^A-Za-z0-9_-]", "_", sid or "unknown")[:80]
    return guard_dir() / "sessions" / (name + ".ci-reads")


def ci_reads_before(sid: str, now: float) -> int:
    """How many CI reads this session made in the window. This read is
    recorded only when it will be allowed, so refused retries do not extend
    the window. Read-modify-write without a lock: parallel calls can lose an
    entry, which errs toward allowing, and the file never outgrows the window."""
    f = _ci_reads_file(sid)
    try:
        prev = [float(x) for x in f.read_text().split()] if f.exists() else []
    except (OSError, ValueError):
        prev = []
    recent = [t for t in prev if now - t < CI_READ_WINDOW_S]
    if len(recent) < MAX_CI_READS:
        try:
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(" ".join(str(t) for t in [*recent, now]))
        except OSError:
            pass
    return len(recent)


def _audit(payload: dict, decision: str, reason: str, summary: str) -> None:
    """One line in the same format as agent_guardrails.py's audit lines."""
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
            "summary": redact(summary)[:300],
        }
        day = _now().strftime("%Y-%m-%d")
        with open(d / f"{day}.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")
    except OSError:
        pass  # logging never blocks work


def cmd_bash(payload: dict) -> int:
    ti = payload.get("tool_input") or {}
    cmd = str(ti.get("command", ""))
    if not cmd or ti.get("run_in_background"):
        return 0
    esc = _ESCAPE.search(cmd)
    found = bash_findings(cmd)
    if not found and not esc and any(is_ci_read(w) for w in commands(cmd)):
        sid = str(payload.get("session_id", ""))
        before = ci_reads_before(sid, _now().timestamp())
        if before >= MAX_CI_READS:
            found.append(
                f"CI state read {before + 1} times in {CI_READ_WINDOW_S // 60} min "
                "(each read is a full model turn)"
            )
    if not found:
        return 0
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
