"""
Module:   agent_usage (service)
Purpose:  Count how often AI assistants call the site's MCP servers: one row
          per Israel day × server × client family (every POST) or tool (every
          tool call), in `agent_usage_daily`. Read back for the admin
          analytics card «סוכני AI באתר». MEH-4610: also, per business, how
          often an assistant showed it in search results or opened its card,
          in `producer_agent_daily`, for the owner's card «עוזרי AI הציגו
          אתכם».
Touches:  agent_usage_daily, producer_agent_daily (upserts from in-memory
          buffers, at most once a minute, on its own one-connection pool).
Does NOT: store anything per request or per person (no IP, no arguments,
          no raw user-agent: the user-agent is folded into a fixed family),
          or ever fail the MCP call it counts (fail-open, like analytics.py).
Related:  services/mcp_sdk.py (_SdkResponse counts the client and sets
          current_family), services/mcp_directory.py (records businesses
          shown and opened),
          services/mcp_protocol.py (call_tool counts the tool),
          services/admin_dashboard.py (build_analytics reads the summary).
History:  07/12/2026, refs MEH-2109 (ora agent-readiness, measure first).
          11/12/2026, MEH-4610: per-business counts.
          12/12/2026, refs MEH-2109: Sapir saw 14,392 «פניות» in 5 days. Every
          POST was counted (initialize, tools/list, notifications: 4-10 per
          question) and our own uptime journey (scripts/checks/mcp_journey.py,
          every 30 minutes) fell into Other. Now each initialize ("connect")
          and each tools/call ("call", as "family:tool") is counted too; the
          admin card shows tool calls by AI assistants only, and says what it
          left out. 20/12: rebuilt on MEH-4593 (#6729), which already skips
          the uptime monitor and our journey entirely (IGNORED).
"""

import json
import time
from collections import Counter
from collections.abc import Iterable
from contextvars import ContextVar
from datetime import date, timedelta
from threading import Lock
from typing import Any
from uuid import UUID

import structlog
from sqlalchemy import Engine, create_engine, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.database import engine
from app.market import MARKET
from app.models import AgentUsageDaily, Producer, ProducerAgentDaily
from app.utils.clock import israel_today, utc_now

logger = structlog.get_logger(__name__)

# Our own checks (the uptime monitor, scripts/checks/mcp_journey.py) are
# IGNORED below and never counted (MEH-4593). Every call to the admin server is the team's own work, whatever assistant
# made it (services/mcp_admin_tools.py, ADMIN_SERVER).
ADMIN_SERVER = "mehamakor-admin"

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
IGNORED = "ignored"
# MEH-4593: vendor-documented monitor IDs and exact IDs used by our scripts.
# https://betterstack.com/docs/uptime/frequently-asked-questions/
_MONITOR_PREFIXES = ("better stack better uptime bot ", "better uptime bot ")
_SCRIPT_USER_AGENTS = frozenset(
    {
        f"mehamakor-mcp-journey/1.0 (+https://{MARKET.site_domain})",
        "mehamakor-agent-questions",
    }
)
SUMMARY_DAYS = 30
# The families whose calls are a person asking through an AI assistant. The
# rest (scripts, MCP Inspector, the ora.ai readiness scanner, unknown
# user-agents) are counted apart and not shown as questions.
ASSISTANTS = frozenset(
    {"Claude", "ChatGPT", "Perplexity", "Gemini", "Cursor", "Copilot"}
)

# MEH-4610: the families that are not an assistant showing a business to a
# person (our own scripts and checks, protocol inspectors, readiness
# scanners). Still counted site-wide; never in an owner's numbers.
NOT_A_PERSON = frozenset({"Script", "MCP Inspector", "ora.ai"})
SHOWN = "shown"
OPENED = "opened"

# MEH-4610: the family of the assistant behind the MCP request being served.
# mcp_sdk sets it once per POST; anyio copies the context into the worker
# thread that runs the tool, so the directory tools read it there. None
# outside an MCP request (a direct call in a test, a script): not counted.
current_family: ContextVar[str | None] = ContextVar("agent_family", default=None)


def agent_family(user_agent: str | None) -> str:
    """The assistant family a user-agent belongs to, from the fixed list."""
    ua = (user_agent or "").lower()
    if ua.startswith(_MONITOR_PREFIXES) or ua in _SCRIPT_USER_AGENTS:
        return IGNORED
    for needle, family in _FAMILIES:
        if needle in ua:
            return family
    return OTHER


def _jsonrpc_message(body: bytes) -> dict[str, Any] | None:
    """The one JSON-RPC message in a POST body, or None. A batch (a JSON
    array) is None: the SDK refuses it with a 400, so it is not counted."""
    try:
        parsed = json.loads(body or b"null")
    except ValueError:
        return None
    return parsed if isinstance(parsed, dict) else None


def record_mcp_post(server: str, family: str, body: bytes) -> None:
    """Count one POST: the family ("client") and an initialize ("connect").
    Each question ("call", as "family:tool") is counted by
    mcp_protocol.call_tool once the tool ran, never from the raw body.
    Nothing for IGNORED (MEH-4593). No I/O; never raises."""
    if family == IGNORED:
        return
    try:
        record(server, "client", family)
        message = _jsonrpc_message(body)
        if message is not None and message.get("method") == "initialize":
            record(server, "connect", family)
    except Exception as exc:  # noqa: BLE001 — telemetry is fail-open by design
        logger.warning(
            "agent_usage_record_failed", server=server, error=type(exc).__name__
        )


# The counts wait in memory and are written at most every FLUSH_SECONDS, by
# whichever request finds them due (rule-5a review 07/12: a write per call
# would take a second pooled connection while the call's own session holds
# one — the MEH-2886 hold-and-wait shape). The writer has its own one-
# connection pool with a short timeout, so it can never hold up the app's
# pool; a lost race or a timeout keeps the counts for the next flush. Counts
# not yet flushed are lost on a restart: at most FLUSH_SECONDS of them.
FLUSH_SECONDS = 60.0
_pending: Counter[tuple[str, str, str]] = Counter()
# (producer id, kind, family) -> calls; MEH-4610.
_pending_producers: Counter[tuple[UUID, str, str]] = Counter()
_pending_lock = Lock()
_flush_lock = Lock()
_last_flush = time.monotonic()
_writer: Engine | None = None


def _writer_engine() -> Engine:
    global _writer
    if _writer is None:
        _writer = create_engine(
            engine.url,
            pool_size=1,
            max_overflow=0,
            pool_timeout=2,
            pool_pre_ping=True,
            # MEH-4443 C3: the same session clock as app/database.py.
            connect_args=(
                {"options": "-c timezone=UTC"}
                if engine.dialect.name == "postgresql"
                else {}
            ),
        )
    return _writer


def record(server: str, kind: str, name: str) -> None:
    """Add one to today's count, in memory. No I/O; never raises."""
    if current_family.get() == IGNORED:
        return
    with _pending_lock:
        _pending[(server[:40], kind, name[:60])] += 1


def record_producers(kind: str, producer_ids: Iterable[UUID]) -> None:
    """MEH-4610: add one to today's `kind` count of each business, for the
    assistant behind the current MCP request. In memory, no I/O; never
    raises. Nothing outside an MCP request, nothing for IGNORED or NOT_A_PERSON."""
    family = current_family.get()
    if family is None or family == IGNORED or family in NOT_A_PERSON:
        return
    with _pending_lock:
        for producer_id in producer_ids:
            _pending_producers[(producer_id, kind, family)] += 1


def _write_producers(
    conn: Any, day: date, batch: dict[tuple[UUID, str, str], int]
) -> None:
    # A business deleted since its count was taken is dropped, not retried:
    # one missing row would fail the whole batch, every minute, for ever.
    ids = list({producer_id for producer_id, _, _ in batch})
    alive = set(conn.execute(select(Producer.id).where(Producer.id.in_(ids))).scalars())
    rows = [
        {
            "producer_id": producer_id,
            "day": day,
            "kind": kind,
            "family": family,
            "calls": calls,
        }
        for (producer_id, kind, family), calls in batch.items()
        if producer_id in alive
    ]
    if not rows:
        return
    # One statement for the whole batch: one per business made a list answer
    # of 20 businesses 20 round trips inside the caller's request.
    stmt = insert(ProducerAgentDaily).values(rows)
    conn.execute(
        stmt.on_conflict_do_update(
            index_elements=["producer_id", "day", "kind", "family"],
            set_={"calls": ProducerAgentDaily.calls + stmt.excluded.calls},
        )
    )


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
            producers = dict(_pending_producers)
            _pending_producers.clear()
        _last_flush = time.monotonic()
        if not batch and not producers:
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
                            # An upsert does not run the column's onupdate.
                            set_={
                                "calls": AgentUsageDaily.calls + calls,
                                "updated_at": utc_now(),
                            },
                        )
                    )
                if producers:
                    _write_producers(conn, day, producers)
        except Exception:  # noqa: BLE001 — telemetry is fail-open by design
            with _pending_lock:
                _pending.update(batch)
                _pending_producers.update(producers)
            logger.warning(
                "agent_usage_flush_failed",
                rows=len(batch),
                producer_rows=len(producers),
            )
    finally:
        _flush_lock.release()


def summary(db: Session, today: date | None = None) -> dict[str, Any]:
    """The last SUMMARY_DAYS Israel days, from the "call" and "connect" rows:
    questions (tool calls) by AI assistants, by assistant and by tool, the
    days with any, and the tool calls left out (ours: every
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
            left_out["other"] += n
    connections = sum(
        n
        for _, server, name, n in rows("connect")
        if name in ASSISTANTS and server != ADMIN_SERVER
    )
    first = (
        db.query(func.min(AgentUsageDaily.day))
        .filter(AgentUsageDaily.kind == "call")
        .scalar()
    )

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
