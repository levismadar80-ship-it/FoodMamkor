"""
Module:   chat_public_tools
Purpose:  The live-data tools of the site chat: the read tools of the public
          MCP server (what Claude and ChatGPT get) plus get_site_stats. A tool
          added to the public server reaches the chat with no change here,
          unless NOT_IN_CHAT names it with a reason.
Touches:  whatever the public tools read, through services/mcp_protocol, in
          one READ ONLY transaction with a 5s statement cap.
Does NOT: choose the tool (chat_intent_router.py), write the answer, fence
          the data or rate-limit (routers/chat.py), or count the call as an
          AI assistant's (services/agent_usage.py).
Related:  services/mcp_protocol.py (PUBLIC_SERVER) · services/chat_db_tools.py
          (get_site_stats) · services/owner_assistant_tools.py (the same idea
          for the dashboard assistant).
History:  27/12/2026, refs MEH-2109 (one tool list for the chat and for
          outside assistants).
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services import agent_usage, chat_db_tools
from app.services.mcp_protocol import PUBLIC_SERVER, call_tool
from app.services.rescue_reads import rescue_bags_enabled, rescue_cities

# Public tools the chat does not offer, and why. Each needs a business's slug,
# which a visitor never types, and the chat makes one lookup per message.
NOT_IN_CHAT: dict[str, str] = {
    "get_business": "one business is answered by chat_business_context (MEH-3481)",
    "get_order_menu": "needs a slug; the order sheet on the business page shows it",
    "quote_order": "needs product ids from get_order_menu",
}

SITE_STATS = "get_site_stats"

# The answer is two or three sentences, so a short list is enough. `total`
# still says how many there are.
RESULTS_MAX = 8
ANSWER_MAX_CHARS = 12_000

# Left out of what the model reads. Contact details: the chat names the
# channel, never the number (MEH-3481). Links and picture fields: the widget
# links only its own list of pages (app/site_pages.py).
_LEFT_OUT = frozenset(
    {
        "contact",
        "phone",
        "url",
        "more_results_url",
        "image",
        "lat",
        "lng",
        "next_cursor",
        "next_offset",
    }
)


class ChatToolError(RuntimeError):
    """The lookup gave no usable answer; the chat answers without it."""


def _offered(tool: dict[str, Any]) -> bool:
    name = tool["name"]
    if name == "search_rescue_bags" and not (rescue_bags_enabled() and rescue_cities()):
        # The chat never speaks of a feature the visitor cannot reach
        # (MEH-2644; the same switches as routers/chat.py _rescue_knowledge).
        return False
    return name in PUBLIC_SERVER.read_only and name not in NOT_IN_CHAT


def model_tools() -> list[dict[str, Any]]:
    """The tools in the Messages API shape."""
    return [
        *(
            {
                "name": tool["name"],
                "description": tool["description"],
                "input_schema": tool["inputSchema"],
            }
            for tool in PUBLIC_SERVER.tools
            if _offered(tool)
        ),
        {
            "name": SITE_STATS,
            "description": (
                "How many businesses, towns, categories in use and upcoming "
                "events the whole site has now."
            ),
            "input_schema": {
                "type": "object",
                "properties": {},
                "additionalProperties": False,
            },
        },
    ]


def _without(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _without(v) for k, v in value.items() if k not in _LEFT_OUT}
    if isinstance(value, list):
        return [_without(v) for v in value]
    return value


def _fit(payload: dict[str, Any]) -> dict[str, Any]:
    """Whole results only, as many as fit in ANSWER_MAX_CHARS."""
    out = dict(payload)
    while len(json.dumps(out, ensure_ascii=False, default=str)) > ANSWER_MAX_CHARS:
        rows = out.get("results")
        if not isinstance(rows, list) or len(rows) < 2:
            raise ChatToolError("the answer is too long")
        out["results"] = rows[:-1]
        out["returned"] = len(rows) - 1
    return out


def _call_public(db: Session, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    # A visitor's chat is not an AI assistant: neither the admin's count nor
    # an owner's «עוזרי AI הציגו אתכם» may grow from it.
    family = agent_usage.current_family.set(agent_usage.IGNORED)
    try:
        db.rollback()  # SET TRANSACTION must come first in its transaction
        db.execute(text("SET TRANSACTION READ ONLY"))
        db.execute(
            text(f"SET LOCAL statement_timeout = {chat_db_tools.STATEMENT_TIMEOUT_MS}")
        )
        result = call_tool(PUBLIC_SERVER, db, name, arguments)
    finally:
        # The connection goes back before the answer's model call (MEH-2886).
        db.rollback()
        agent_usage.current_family.reset(family)
    if result.get("isError"):
        raise ChatToolError(result["content"][0]["text"])
    data: dict[str, Any] = json.loads(result["content"][0]["text"])
    return data


def run(db: Session, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """One lookup's data for the prompt. Raises on anything unusable; the
    caller answers without live data."""
    if name == SITE_STATS:
        return chat_db_tools.get_site_stats()
    tool = next((t for t in PUBLIC_SERVER.tools if t["name"] == name), None)
    if tool is None or not _offered(tool):
        raise ChatToolError(f"unknown tool {name!r}")
    args = dict(arguments)
    if "limit" in tool["inputSchema"]["properties"]:
        asked = args.get("limit")
        args["limit"] = (
            min(asked, RESULTS_MAX) if isinstance(asked, int) else RESULTS_MAX
        )
    return _fit(_without(_call_public(db, name, args)))
