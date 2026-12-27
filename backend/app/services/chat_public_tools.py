# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-2109 PR)
"""
Module:   chat_public_tools
Purpose:  The live-data tools of the site chat: the read tools of the public
          MCP server (what Claude and ChatGPT get) plus get_site_stats. A tool
          added to the public server reaches the chat with no change here,
          unless NOT_IN_CHAT names it with a reason.
Touches:  whatever the public tools read, through services/mcp_protocol, in
          a session of its own: every transaction READ ONLY, 5s a statement.
Does NOT: choose the tool (chat_intent_router.py), write the answer, fence
          the data or rate-limit (routers/chat.py), count the call as an
          AI assistant's (services/agent_usage.py), log the search or call a
          model for it (search_service.WORDS_ONLY).
Related:  services/mcp_protocol.py (PUBLIC_SERVER) · services/chat_db_tools.py
          (get_site_stats) · services/owner_assistant_tools.py (the same idea
          for the dashboard assistant).
History:  27/12/2026, refs MEH-2109 (one tool list for the chat and for
          outside assistants).
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from contextlib import contextmanager
from copy import deepcopy
from typing import Any

from sqlalchemy import event, text
from sqlalchemy.orm import Session

from app.database import engine
from app.services import agent_usage, chat_db_tools
from app.services.mcp_protocol import PUBLIC_SERVER, call_tool
from app.services.rescue_reads import rescue_bags_enabled, rescue_cities
from app.services.search_service import WORDS_ONLY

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
# links only its own list of pages (app/site_pages.py). sells_on_site is the
# old name of walk_in_store and reads as «orders on the site».
_LEFT_OUT = frozenset(
    {
        "address",
        "contact",
        "contact_email",
        "email",
        "facebook",
        "image",
        "instagram",
        "lat",
        "lng",
        "more_results_url",
        "next_cursor",
        "next_offset",
        "phone",
        "sells_on_site",
        "url",
        "website",
        "whatsapp",
    }
)

# The same details where a business typed them into its own text. A phone is
# matched by its shape, so a date with an hour («08.12.2026 10:00») stays.
_CONTACT_IN_TEXT = re.compile(
    r"(?:https?://|www\.)\S+"
    r"|[\w.+-]+@[\w-]+\.[\w.-]+"
    r"|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:co\.il|org\.il|com|net|org|me|io)\b(?:/\S*)?"
    r"|(?<!\d)(?:(?:\+|00)?972[\s.-]*(?:\(0\)|0)?|\(?0)(?:5\d|7\d|[23489])\)?"
    r"[\s./–-]{0,3}"
    r"(?:\d{3}[\s.-]?\d{2}[\s.-]?\d{2}|\d{2}[\s.-]?\d{2}[\s.-]?\d{3})(?!\d)"
    r"|(?<!\d)1[\s-]?[78]00[\s-]?\d{3}[\s-]?\d{3}(?!\d)"
    r"|(?<!\w)\*\d{4}\b",
    re.IGNORECASE,
)

# The chat shows one page of results, so it is never offered another.
_PAGING = ("cursor", "offset")
_BAGS_TOOL = "search_rescue_bags"
_BAGS_OFFER = "rescue_today"


class ChatToolError(RuntimeError):
    """The lookup gave no usable answer; the chat answers without it."""


def bags_on() -> bool:
    """The chat never speaks of a feature the visitor cannot reach (MEH-2644;
    the same switches as routers/chat.py _rescue_knowledge)."""
    return rescue_bags_enabled() and bool(rescue_cities())


def _offered_in_chat(tool: dict[str, Any]) -> bool:
    name = tool["name"]
    if name == _BAGS_TOOL and not bags_on():
        return False
    return name in PUBLIC_SERVER.read_only and name not in NOT_IN_CHAT


def _chat_schema(tool: dict[str, Any]) -> dict[str, Any]:
    schema: dict[str, Any] = deepcopy(tool["inputSchema"])
    for key in _PAGING:
        schema["properties"].pop(key, None)
    offers = schema["properties"].get("offers")
    if offers and not bags_on():
        offers["items"]["enum"].remove(_BAGS_OFFER)
        offers["maxItems"] -= 1
        offers["description"] = "Businesses with ANY of these right now."
    return schema


def chat_model_tools() -> list[dict[str, Any]]:
    """The tools in the Messages API shape."""
    return [
        *(
            {
                "name": tool["name"],
                "description": tool["description"],
                "input_schema": _chat_schema(tool),
            }
            for tool in PUBLIC_SERVER.tools
            if _offered_in_chat(tool)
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


def _without_contacts(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _without_contacts(v) for k, v in value.items() if k not in _LEFT_OUT}
    if isinstance(value, list):
        return [_without_contacts(v) for v in value]
    if isinstance(value, str):
        return _CONTACT_IN_TEXT.sub("…", value)
    return value


def _fit_for_chat(payload: dict[str, Any]) -> dict[str, Any]:
    """Whole results only, as many as fit in ANSWER_MAX_CHARS."""
    out = dict(payload)
    while len(json.dumps(out, ensure_ascii=False, default=str)) > ANSWER_MAX_CHARS:
        rows = out.get("results")
        if not isinstance(rows, list) or len(rows) < 2:
            raise ChatToolError("the answer is too long")
        out["results"] = rows[:-1]
        out["returned"] = len(rows) - 1
    return out


@contextmanager
def _reading() -> Iterator[Session]:
    """A session that cannot write. Read-only is set on the connection and the
    cap at the start of every transaction, so a commit or a rollback inside a
    tool does not end either."""
    with (
        engine.connect().execution_options(postgresql_readonly=True) as conn,
        Session(bind=conn) as db,
    ):

        @event.listens_for(db, "after_begin")
        def _cap(_session: Any, _transaction: Any, connection: Any) -> None:
            connection.execute(
                text(
                    "SET LOCAL statement_timeout = "
                    f"{chat_db_tools.STATEMENT_TIMEOUT_MS}"
                )
            )

        yield db


def _call_public(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    # A visitor's chat is not an AI assistant: neither the admin's count nor
    # an owner's «עוזרי AI הציגו אתכם» may grow from it.
    family = agent_usage.current_family.set(agent_usage.IGNORED)
    words_only = WORDS_ONLY.set(True)
    try:
        with _reading() as db:
            result = call_tool(PUBLIC_SERVER, db, name, arguments)
    finally:
        WORDS_ONLY.reset(words_only)
        agent_usage.current_family.reset(family)
    if result.get("isError"):
        # Never the tool's own words: they quote what the visitor typed.
        raise ChatToolError(f"{name} refused its arguments")
    data: dict[str, Any] = json.loads(result["content"][0]["text"])
    return data


def run_chat_tool(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """One lookup's data for the prompt. Raises on anything unusable; the
    caller answers without live data."""
    if name == SITE_STATS:
        return chat_db_tools.get_site_stats()
    tool = next((t for t in PUBLIC_SERVER.tools if t["name"] == name), None)
    if tool is None or not _offered_in_chat(tool):
        raise ChatToolError("not a tool of the chat")
    properties = _chat_schema(tool)["properties"]
    args = {k: v for k, v in arguments.items() if k not in _PAGING}
    if _BAGS_OFFER in (args.get("offers") or []) and not bags_on():
        raise ChatToolError(f"{name} refused its arguments")
    if "limit" in properties:
        asked = args.get("limit")
        args["limit"] = (
            min(asked, RESULTS_MAX) if isinstance(asked, int) else RESULTS_MAX
        )
    return _fit_for_chat(_without_contacts(_call_public(name, args)))
