"""
Module:   agent_usage (service)
Purpose:  Count how often AI assistants call the site's MCP servers: one row
          per Israel day × server × client family (every POST) or tool (every
          tool call), in `agent_usage_daily`. Read back for the admin
          analytics card «סוכני AI באתר».
Touches:  agent_usage_daily (upsert from an in-memory buffer, at most once
          a minute, on its own one-connection pool).
Does NOT: store anything per request or per person (no IP, no arguments,
          no raw user-agent: the user-agent is folded into a fixed family),
          or ever fail the MCP call it counts (fail-open, like analytics.py).
Related:  services/mcp_sdk.py (_SdkResponse counts the client),
          services/mcp_protocol.py (call_tool counts the tool),
          services/admin_dashboard.py (build_analytics reads the summary).
History:  07/12/2026, refs MEH-2109 (ora agent-readiness, measure first).
"""

import time
from collections import Counter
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

# (needle in the lower-cased user-agent, family). First match wins, so a more
# specific needle comes before a generic one ("claude" before "python").
# A fixed list is what keeps the table bounded: never store the raw header.
_FAMILIES: tuple[tuple[str, str], ...] = (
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


def agent_family(user_agent: str | None) -> str:
    """The assistant family a user-agent belongs to, from the fixed list."""
    ua = (user_agent or "").lower()
    for needle, family in _FAMILIES:
        if needle in ua:
            return family
    return OTHER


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
    """The last SUMMARY_DAYS Israel days: totals by client family and by tool,
    and how many days had any call. Most used first."""
    since = (today or israel_today()) - timedelta(days=SUMMARY_DAYS - 1)

    def totals(kind: str) -> list[dict[str, Any]]:
        rows = (
            db.query(AgentUsageDaily.name, func.sum(AgentUsageDaily.calls))
            .filter(AgentUsageDaily.kind == kind, AgentUsageDaily.day >= since)
            .group_by(AgentUsageDaily.name)
            .order_by(func.sum(AgentUsageDaily.calls).desc(), AgentUsageDaily.name)
            .all()
        )
        return [{"name": name, "count": int(n)} for name, n in rows]

    active_days = (
        db.query(func.count(func.distinct(AgentUsageDaily.day)))
        .filter(AgentUsageDaily.kind == "client", AgentUsageDaily.day >= since)
        .scalar()
    )
    clients = totals("client")
    return {
        "days": SUMMARY_DAYS,
        "requests": sum(row["count"] for row in clients),
        "active_days": int(active_days or 0),
        "clients": clients,
        "tools": totals("tool"),
    }
