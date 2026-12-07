"""
Module:   agent_usage (service)
Purpose:  Count how often AI assistants call the site's MCP servers: one row
          per Israel day × server × client family (every POST) or tool (every
          tool call), in `agent_usage_daily`. Read back for the admin
          analytics card «סוכני AI באתר».
Touches:  agent_usage_daily (upsert, own short session).
Does NOT: store anything per request or per person (no IP, no arguments,
          no raw user-agent: the user-agent is folded into a fixed family),
          or ever fail the MCP call it counts (fail-open, like analytics.py).
Related:  services/mcp_sdk.py (_SdkResponse counts the client),
          services/mcp_protocol.py (call_tool counts the tool),
          services/admin_dashboard.py (build_analytics reads the summary).
History:  07/12/2026, refs MEH-2109 (ora agent-readiness, measure first).
"""

from datetime import date, timedelta
from typing import Any

import structlog
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.database import SessionLocal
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


def record(server: str, kind: str, name: str) -> None:
    """Add one to today's count. Its own session: the MCP call's session may
    be mid-transaction (owner tools write), and a count must never commit or
    roll back someone else's work. Never raises."""
    try:
        with SessionLocal() as db:
            stmt = insert(AgentUsageDaily).values(
                day=israel_today(), server=server[:40], kind=kind, name=name[:60], calls=1
            )
            db.execute(
                stmt.on_conflict_do_update(
                    index_elements=["day", "server", "kind", "name"],
                    set_={"calls": AgentUsageDaily.calls + 1},
                )
            )
            db.commit()
    except Exception:  # noqa: BLE001 — telemetry is fail-open by design
        logger.warning("agent_usage_record_failed", server=server, kind=kind)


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
