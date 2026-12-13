"""
Module:   agent_usage (service)
Purpose:  Count how often AI assistants call the site's MCP servers: one row
          per Israel day × server × kind × name, in `agent_usage_daily`. Kinds:
          "client" (every POST, by assistant family), "tool" (every tool
          call), "connect" (every initialize, by family) and "call" (every
          tools/call, as "family:tool"). Read back for the admin analytics
          card «סוכני AI באתר», which shows only "call" rows from AI
          assistants: a question a person's assistant asked, not the protocol
          traffic around it and not our own checks.
Touches:  agent_usage_daily (upsert from an in-memory buffer, at most once
          a minute, on its own one-connection pool).
Does NOT: store anything per request or per person (no IP, no arguments,
          no raw user-agent: the user-agent is folded into a fixed family),
          or ever fail the MCP call it counts (fail-open, like analytics.py).
Related:  services/mcp_sdk.py (_SdkResponse counts the client),
          services/mcp_protocol.py (call_tool counts the tool),
          services/admin_dashboard.py (build_analytics reads the summary).
History:  07/12/2026, refs MEH-2109 (ora agent-readiness, measure first).
          12/12/2026, refs MEH-2109: Sapir saw 14,392 «פניות» in 5 days. Every
          POST was counted (initialize, tools/list, notifications: 4-10 per
          question) and our own uptime journey (scripts/checks/mcp_journey.py,
          every 30 minutes) fell into Other. The card now counts tool calls by
          AI assistants only, and says what it left out.
"""

import json
import time
from collections import Counter
from collections.abc import Collection
from datetime import date, timedelta
from threading import Lock
from typing import Any

import structlog
from sqlalchemy import Engine, create_engine, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.database import engine
from app.models import AgentUsageDaily
from app.utils.clock import israel_today

logger = structlog.get_logger(__name__)

# Our own checks: scripts/checks/mcp_journey.py (every uptime tick) and any
# script of ours sends a user-agent that starts with "mehamakor-". A connector
# URL that carries ?via=mehamakor (the team's own Claude) counts as ours too.
OURS = "Mehamakor"
OURS_QUERY_MARK = "via=mehamakor"
# Every call to the admin server is the team's own work, whatever assistant
# made it (services/mcp_admin_tools.py, ADMIN_SERVER).
ADMIN_SERVER = "mehamakor-admin"

# (needle in the lower-cased user-agent, family). First match wins, so a more
# specific needle comes before a generic one ("claude" before "python", and
# our own "mehamakor-" before everything).
# A fixed list is what keeps the table bounded: never store the raw header.
_FAMILIES: tuple[tuple[str, str], ...] = (
    ("mehamakor-", OURS),
    ("claude", "Claude"),
    ("anthropic", "Claude"),
    ("chatgpt", "ChatGPT"),
    ("openai", "ChatGPT"),
    ("perplexity", "Perplexity"),
    ("gemini", "Gemini"),
    ("google", "Gemini"),
    ("cursor", "Cursor"),
    ("copilot", "Copilot"),
    ("vscode", "Copilot"),
    ("mcp-inspector", "MCP Inspector"),
    ("ora.ai", "ora.ai"),
    ("python", "Script"),
    ("node", "Script"),
    ("undici", "Script"),
    ("axios", "Script"),
    ("curl", "Script"),
    ("go-http", "Script"),
)
OTHER = "Other"
SUMMARY_DAYS = 30
# The families whose calls are a person asking through an AI assistant. The
# rest (scripts, MCP Inspector, the ora.ai readiness scanner, unknown
# user-agents, our own checks) are counted apart and not shown as questions.
ASSISTANTS = frozenset({"Claude", "ChatGPT", "Perplexity", "Gemini", "Cursor", "Copilot"})


def agent_family(user_agent: str | None, query_string: str = "") -> str:
    """The assistant family a user-agent belongs to, from the fixed list.
    A request whose query string carries OURS_QUERY_MARK is ours."""
    if OURS_QUERY_MARK in (query_string or "").lower():
        return OURS
    ua = (user_agent or "").lower()
    for needle, family in _FAMILIES:
        if needle in ua:
            return family
    return OTHER


def _jsonrpc_messages(body: bytes) -> list[dict[str, Any]]:
    """The JSON-RPC messages in a POST body (one object, or a batch)."""
    try:
        parsed = json.loads(body or b"null")
    except ValueError:
        return []
    items = parsed if isinstance(parsed, list) else [parsed]
    return [item for item in items if isinstance(item, dict)]


def record_mcp_post(
    server: str, family: str, body: bytes, tool_names: Collection[str]
) -> None:
    """Count one POST: the family ("client"), each initialize ("connect") and
    each tools/call of a tool the server has ("call", as "family:tool"). A
    tool name the server does not register is not stored, so the table stays
    bounded. No I/O; never raises."""
    try:
        record(server, "client", family)
        for message in _jsonrpc_messages(body):
            method = message.get("method")
            if method == "initialize":
                record(server, "connect", family)
            elif method == "tools/call":
                params = message.get("params")
                name = params.get("name") if isinstance(params, dict) else None
                if isinstance(name, str) and name in tool_names:
                    record(server, "call", f"{family}:{name}")
    except Exception:  # noqa: BLE001 — telemetry is fail-open by design
        logger.warning("agent_usage_record_failed", server=server)


# The counts wait in memory and are written at most every FLUSH_SECONDS, by
# whichever request finds them due (rule-5a review 07/12: a write per call
# would take a second pooled connection while the call's own session holds
# one — the MEH-2886 hold-and-wait shape). The writer has its own one-
# connection pool with a short timeout, so it can never hold up the app's
# pool; a lost race or a timeout keeps the counts for the next flush. Counts
# not yet flushed are lost on a restart: at most FLUSH_SECONDS of them.
FLUSH_SECONDS = 60.0
_pending: Counter[tuple[str, str, str]] = Counter()
_pending_lock = Lock()
_flush_lock = Lock()
_last_flush = time.monotonic()
_writer: Engine | None = None


def _writer_engine() -> Engine:
    global _writer
    if _writer is None:
        _writer = create_engine(
            engine.url, pool_size=1, max_overflow=0, pool_timeout=2, pool_pre_ping=True
        )
    return _writer


def record(server: str, kind: str, name: str) -> None:
    """Add one to today's count, in memory. No I/O; never raises."""
    with _pending_lock:
        _pending[(server[:40], kind, name[:60])] += 1


def flush_if_due(force: bool = False) -> None:
    """Write the waiting counts to `agent_usage_daily` if FLUSH_SECONDS have
    passed (or `force`). Only one thread writes at a time; the others return
    at once. Never raises: on failure the counts go back for the next try."""
    global _last_flush
    if not force and time.monotonic() - _last_flush < FLUSH_SECONDS:
        return
    if not _flush_lock.acquire(blocking=False):
        return
    try:
        with _pending_lock:
            batch = dict(_pending)
            _pending.clear()
        _last_flush = time.monotonic()
        if not batch:
            return
        day = israel_today()
        try:
            with _writer_engine().begin() as conn:
                for (server, kind, name), calls in batch.items():
                    stmt = insert(AgentUsageDaily).values(
                        day=day, server=server, kind=kind, name=name, calls=calls
                    )
                    conn.execute(
                        stmt.on_conflict_do_update(
                            index_elements=["day", "server", "kind", "name"],
                            set_={"calls": AgentUsageDaily.calls + calls},
                        )
                    )
        except Exception:  # noqa: BLE001 — telemetry is fail-open by design
            with _pending_lock:
                _pending.update(batch)
            logger.warning("agent_usage_flush_failed", rows=len(batch))
    finally:
        _flush_lock.release()


def summary(db: Session, today: date | None = None) -> dict[str, Any]:
    """The last SUMMARY_DAYS Israel days, from the "call" and "connect" rows:
    questions (tool calls) by AI assistants, by assistant and by tool, the
    days with any, and the tool calls left out (ours: our checks and every
    call to the admin server; other: scripts and unknown clients).
    `since` is the first day with "call" rows when that day falls inside the
    window (the window is then only partly counted: older days counted every
    POST, which this card no longer shows), else None. Most used first."""
    since = (today or israel_today()) - timedelta(days=SUMMARY_DAYS - 1)

    def rows(kind: str) -> list[tuple[Any, str, str, int]]:
        found = (
            db.query(
                AgentUsageDaily.day,
                AgentUsageDaily.server,
                AgentUsageDaily.name,
                func.sum(AgentUsageDaily.calls),
            )
            .filter(AgentUsageDaily.kind == kind, AgentUsageDaily.day >= since)
            .group_by(AgentUsageDaily.day, AgentUsageDaily.server, AgentUsageDaily.name)
            .all()
        )
        return [(day, server, name, int(n)) for day, server, name, n in found]

    by_assistant: Counter[str] = Counter()
    by_tool: Counter[str] = Counter()
    left_out: Counter[str] = Counter()
    days: set[Any] = set()
    for day, server, name, n in rows("call"):
        family, _, tool = name.partition(":")
        if server == ADMIN_SERVER:
            left_out["ours"] += n
        elif family in ASSISTANTS:
            by_assistant[family] += n
            by_tool[tool] += n
            days.add(day)
        else:
            left_out["ours" if family == OURS else "other"] += n
    connections = sum(
        n for _, server, name, n in rows("connect") if name in ASSISTANTS and server != ADMIN_SERVER
    )
    first = db.query(func.min(AgentUsageDaily.day)).filter(AgentUsageDaily.kind == "call").scalar()

    def ranked(counts: Counter[str]) -> list[dict[str, Any]]:
        return [
            {"name": name, "count": n}
            for name, n in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
        ]

    return {
        "days": SUMMARY_DAYS,
        "since": first.isoformat() if first and first > since else None,
        "questions": sum(by_assistant.values()),
        "connections": connections,
        "active_days": len(days),
        "assistants": ranked(by_assistant),
        "tools": ranked(by_tool),
        "left_out": {"ours": left_out["ours"], "other": left_out["other"]},
    }
