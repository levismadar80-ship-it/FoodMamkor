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
          frontend/components/ChatMessageText.jsx (renders the links).
History:  27/12/2026, refs MEH-2109 (one tool list for the chat and for
          outside assistants); 28/12, the links and notes of MEH-4467's
          chat_search_tools, which this module replaced.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from contextlib import contextmanager
from copy import deepcopy
from typing import Any, NamedTuple

from sqlalchemy import event, text
from sqlalchemy.orm import Session

from app.database import engine
from app.services import agent_usage, chat_db_tools
from app.services.mcp_directory import site_url
from app.services.mcp_protocol import PUBLIC_SERVER, call_tool
from app.services.natural_search import ALLERGEN_PHRASES, DIET_PHRASES
from app.services.rescue_reads import rescue_bags_enabled, rescue_cities
from app.services.search_service import WORDS_ONLY

# Public tools the chat does not offer, and why. Each needs a business's slug,
# which a visitor never types, and the chat makes one lookup per message.
NOT_IN_CHAT: dict[str, str] = {
    "get_business": "one business is answered by chat_business_context (MEH-3481)",
    "get_order_menu": "needs a slug; the order sheet on the business page shows it",
    "quote_order": "needs product ids from get_order_menu",
    "get_site_info": "the prompt already holds these answers (chat_site_knowledge)",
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
        "slug",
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


# What the answer must say beside the data (MEH-4467).
NOTE_DECLARED = (
    "הסימון הוא הצהרה של בית העסק. אמרי את זה, ושמי שיש לו רגישות או אלרגיה "
    "כדאי שישאל את בית העסק לפני שמזמינים."
)
NOTE_CORRECTED = 'לא נמצא דבר למילים שנכתבו, והחיפוש היה אחרי "{}": אמרי את זה.'
NOTE_ALL = "לא נמצא דבר למילים שנכתבו. אלה כל הפתוחים כרגע: אמרי את זה."

# Their marks are what the business declared, not something we checked.
_DECLARED_ARGS = ("diet", "fully", "allergen_free")
# «סדנה» misses «סדנת לחם»: with nothing found, these list what is open.
_ALL_WHEN_NONE = frozenset({"search_group_buys", "search_experiences"})


class ChatAnswer(NamedTuple):
    """One lookup: what the model reads, what it must say, and where each name
    in it leads. The model never sees or writes an address."""

    data: dict[str, Any]
    notes: list[str]
    pages: dict[str, str]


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
    tool does not end either. autoflush is off as in SessionLocal: a listing
    puts computed values on the rows it read (attach_badge_fields), and the
    next query would send them as an UPDATE, which this session refuses."""
    with (
        engine.connect().execution_options(postgresql_readonly=True) as conn,
        Session(bind=conn, autoflush=False) as db,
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


def _joinable(payload: dict[str, Any]) -> dict[str, Any]:
    """A group buy that is full or closed to new people is «open» until it
    ends. The chat offers only what can still be joined."""
    rows = [
        row
        for row in payload["results"]
        if not row["joins_closed"] and row["units_left"] != 0
    ]
    gone = len(payload["results"]) - len(rows)
    return {
        **payload,
        "results": rows,
        "returned": len(rows),
        "total": payload["total"] - gone,
    }


def _names_a_diet(query: Any) -> bool:
    """The search reads «לחם ללא גלוטן» as a diet mark by itself."""
    text_ = str(query or "").replace("-", " ")
    return any(phrase in text_ for phrase in (*DIET_PHRASES, *ALLERGEN_PHRASES))


def _look_up(name: str, args: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """The tool's answer and the notes the reply owes about it."""
    found = _call_public(name, args)
    notes = []
    if name in _ALL_WHEN_NONE and args.get("query") and not found["results"]:
        found = _call_public(name, {k: v for k, v in args.items() if k != "query"})
        if found["results"]:
            notes.append(NOTE_ALL)
    if name == "search_group_buys" and args.get("status") in (None, "open"):
        found = _joinable(found)
    corrected = found.pop("corrected_query", None)
    if corrected:
        notes.append(NOTE_CORRECTED.format(corrected))
    if any(args.get(k) for k in _DECLARED_ARGS) or _names_a_diet(args.get("query")):
        notes.append(NOTE_DECLARED)
    return found, notes


def _pages(payload: dict[str, Any]) -> dict[str, str]:
    """The page of every result and of the business behind it, by its name. A
    name two pages share («סדנת לחם» at two businesses) is left out: the link
    could be the wrong one."""
    home = site_url()
    paths: dict[str, set[str]] = {}
    for row in payload.get("results") or []:
        for named in (row, row.get("business") or {}):
            text_, url = named.get("title") or named.get("name"), named.get("url")
            if text_ and url and url.startswith(home):
                paths.setdefault(text_, set()).add("/" + url.removeprefix(home))
    return {text_: found.pop() for text_, found in paths.items() if len(found) == 1}


def links(pages: dict[str, str], reply: str) -> list[dict[str, str]]:
    """The names of `pages` the reply uses, as {text, href}. Built from our own
    rows, so a made-up name leads nowhere."""
    return [
        {"text": text_, "href": href} for text_, href in pages.items() if text_ in reply
    ]


def run_chat_tool(name: str, arguments: dict[str, Any]) -> ChatAnswer:
    """One lookup's data for the prompt. Raises on anything unusable; the
    caller answers without live data."""
    if name == SITE_STATS:
        return ChatAnswer(chat_db_tools.get_site_stats(), [], {})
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
    found, notes = _look_up(name, args)
    return ChatAnswer(_fit_for_chat(_without_contacts(found)), notes, _pages(found))
