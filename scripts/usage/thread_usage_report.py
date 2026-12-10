#!/usr/bin/env python3
"""
Module:   thread_usage_report (MEH-4467, Sapir 09/12/2026 decision card «1+2+3»)
Purpose:  A weekly per-thread usage report from the shared audit log: for each
          session, how many tool calls, how many Bash and subagent calls, on
          which models the subagents ran, how many waits token_guard blocked or
          let through with `wait-ok`, and the hours between its first and last
          call (a span, not time spent working). Sorted by tool calls,
          heaviest first, so the outliers are on top. Rows are session ids
          (the log has no thread titles); days are UTC; a tool call that
          failed has no PostToolUse line and is not counted.
Touches:  reads $AGENT_GUARD_DIR/audit/*.jsonl (default
          /mnt/project-files/agent-guardrails); writes nothing unless --out.
Does NOT: count tokens. The audit log holds tool calls only; tool calls are the
          proxy (each one is a model turn). A token count needs the session
          transcripts or Claude Code's OpenTelemetry export, neither of which
          reaches the shared folder today.
Related:  .claude/hooks/agent_guardrails.py (audit lines) ·
          scripts/hooks/token_guard.py (wait-gate and subagent lines) ·
          tests/test_token_guard.py
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path


def guard_dir() -> Path:
    env = os.environ.get("AGENT_GUARD_DIR")
    if env:
        return Path(env)
    shared = Path("/mnt/project-files")
    if shared.is_dir():
        return shared / "agent-guardrails"
    return Path.home() / ".claude" / "agent-guardrails"


def read_lines(audit: Path, since: dt.date, until: dt.date) -> list[dict]:
    rows = []
    for f in sorted(audit.glob("*.jsonl")):
        try:
            day = dt.date.fromisoformat(f.stem)
        except ValueError:
            continue
        if not since <= day <= until:
            continue
        try:
            text = f.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        for raw in text.splitlines():
            try:
                row = json.loads(raw)
            except ValueError:
                continue
            if isinstance(row, dict):
                rows.append(row)
    return rows


def summarize(rows: list[dict]) -> list[dict]:
    per: dict[str, dict] = defaultdict(
        lambda: {
            "calls": 0,
            "bash": 0,
            "agents": Counter(),
            "blocked": 0,
            "wait_ok": 0,
            "first": "",
            "last": "",
        }
    )
    for r in rows:
        s = per[r.get("session") or "(unknown)"]
        ts = r.get("ts", "")
        s["first"] = min(s["first"] or ts, ts)
        s["last"] = max(s["last"], ts)
        reason = r.get("reason", "")
        if reason == "subagent":
            model = str(r.get("summary", "")).split()[0].removeprefix("model=")
            s["agents"][model] += 1
        elif reason == "wait-gate":
            s["blocked"] += 1
        elif reason == "wait-ok":
            s["wait_ok"] += 1
        elif r.get("event") == "PostToolUse":
            s["calls"] += 1
            if r.get("tool") == "Bash":
                s["bash"] += 1
    out = [dict(session=k, **v) for k, v in per.items()]
    out.sort(key=lambda x: x["calls"], reverse=True)
    return out


def _hours(first: str, last: str) -> str:
    try:
        d = dt.datetime.fromisoformat(last) - dt.datetime.fromisoformat(first)
    except ValueError:
        return "?"
    return f"{d.total_seconds() / 3600:.1f}"


def render(summary: list[dict], since: dt.date, until: dt.date) -> str:
    lines = [f"# Thread usage {since} to {until}", ""]
    if not summary:
        lines.append(
            "No audit lines in this window. Either no thread ran, or "
            "the hooks are not installed in the threads (check "
            "`/etc/claude-code/managed-settings.json` in a new thread)."
        )
        return "\n".join(lines) + "\n"
    total = sum(s["calls"] for s in summary)
    models = Counter()
    for s in summary:
        models.update(s["agents"])
    lines += [
        (
            f"Sessions: {len(summary)} · tool calls: {total} · "
            f"waits blocked: {sum(s['blocked'] for s in summary)} · "
            f"waits let through (wait-ok): {sum(s['wait_ok'] for s in summary)}"
        ),
        "Subagents by model: "
        + (", ".join(f"{m} {n}" for m, n in models.most_common()) or "none"),
        "",
        "| Session | Tool calls | Bash | Subagents (model) | Waits blocked | wait-ok | Span (h) |",
        "|---|---|---|---|---|---|---|",
    ]
    for s in summary:
        ag = ", ".join(f"{m} {n}" for m, n in s["agents"].most_common()) or "-"
        lines.append(
            f"| {s['session']} | {s['calls']} | {s['bash']} | {ag} | "
            f"{s['blocked']} | {s['wait_ok']} | {_hours(s['first'], s['last'])} |"
        )
    return "\n".join(lines) + "\n"


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--until", default="", help="YYYY-MM-DD, default today (UTC)")
    ap.add_argument("--out", default="", help="write the report here too")
    a = ap.parse_args(argv)
    until = (
        dt.date.fromisoformat(a.until)
        if a.until
        else dt.datetime.now(dt.timezone.utc).date()
    )
    since = until - dt.timedelta(days=a.days - 1)
    text = render(
        summarize(read_lines(guard_dir() / "audit", since, until)), since, until
    )
    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(text, encoding="utf-8")
    sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
