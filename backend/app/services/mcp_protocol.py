"""
Module:   mcp_protocol
Purpose:  What our MCP servers have in common: the public directory tools and
          their schemas, McpServer (a server's tools, handlers, instructions),
          and call_tool, which checks a call's arguments, runs its handler and
          logs one line.
Touches:  nothing itself; call_tool runs services/mcp_directory.py and
          services/mcp_activities.py (or another server's handlers).
Does NOT: speak JSON-RPC: initialize, tools/list, versions and protocol errors
          are the official SDK's (services/mcp_sdk.py). Routing, auth and
          rate limits live in routers/mcp*.py.
Related:  https://modelcontextprotocol.io/specification/2025-11-25/server/tools
History:  MEH-2109 (creation); owner MCP chunk A (03/12/2026): McpServer, so
          the owner server (routers/mcp_owner.py) shares this protocol.
          Core hardening (04/12/2026): arguments checked against each
          inputSchema (jsonschema-rs), a crash answers -32603 and is logged,
          one log line per tool call. 04/12/2026 (Sapir: move to the SDK
          now): the hand-written JSON-RPC dispatcher is gone; the SDK
          (`mcp` 2.x) answers the protocol, including 2026-07-28.
"""

import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import jsonschema_rs

from app.market import MARKET
from app.services.mcp_paging import CURSOR_SCHEMA, OFFSET_SCHEMA
from app.services.mcp_search_args import ARG_SCHEMAS as SEARCH_ARG_SCHEMAS
from app.schemas.schemas import DELIVERY_DAYS
from app.services import (
    agent_usage,
    chat_site_knowledge,
    mcp_activities,
    mcp_apps,
    mcp_directory,
    mcp_orders,
)
from app.services.mcp_directory import ToolInputError
from app.services.mcp_output_docs import OUTPUT_DOCS

SERVER_INFO = {"name": "mehamakor", "title": "מהמקור", "version": "1.4.0"}
# MEH-2109: the logo and site every server names in its serverInfo (MCP
# 2025-11-25 Implementation.icons / websiteUrl, SEP-973), so a client that
# reads them shows the logo instead of a letter. Files: frontend/public/.
# The server card (frontend/public/.well-known/mcp/server-card.json) lists
# the same icons; tests/test_meh2109_mcp_icons.py holds the two equal.
SERVER_WEBSITE = f"https://{MARKET.site_domain}"
SERVER_ICONS: list[dict[str, Any]] = [
    {
        "src": f"{SERVER_WEBSITE}/icon-512.png",
        "mimeType": "image/png",
        "sizes": ["512x512"],
    },
    {
        "src": f"{SERVER_WEBSITE}/icon-192.png",
        "mimeType": "image/png",
        "sizes": ["192x192"],
    },
]
INSTRUCTIONS = (
    f"Mehamakor ({MARKET.site_domain}) is a hand-curated Hebrew directory of local "
    "food businesses in Israel: farms, bakeries, home kitchens, "
    "cheese makers, honey, olive oil and more. Every business was approved by "
    "a person. Besides the businesses it lists their upcoming events, open "
    "group buys, rescue bags of surplus food and recipes. Search in Hebrew for best results (e.g. query 'גבינות', city "
    "'חיפה'). Always give the user the business page URL from the result; "
    "orders and contact happen with the business itself. For a business that "
    "takes orders on the site, get_order_menu shows what can be ordered and "
    "when, and quote_order prices a cart; the order itself is sent on the "
    "business page; the business confirms it (some automatically) and is "
    "paid directly. For how the site itself works, what it costs a business "
    "and its guides for owners, use get_site_info. "
    "In a read tool's answer, a field missing from an item has no "
    "value; [] still means none."
)

INVALID_REQUEST = -32600
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603
ERROR_TEXT_MAX = 300

logger = logging.getLogger(__name__)

# MEH-2109: all four hints explicit — ChatGPT app review requires readOnly,
# destructive and openWorld set on every tool (apps-sdk submission guidelines).
_READ_ONLY = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "openWorldHint": False,
    "idempotentHint": True,
}

TOOLS: list[dict[str, Any]] = [
    {
        "name": "search_businesses",
        "title": "Search local food businesses",
        # MEH-2109: hosts with MCP Apps render the result as cards.
        "_meta": mcp_apps.TOOL_META,
        "description": (
            "Find approved local food businesses in Israel. All filters are "
            "optional and combine with AND, except service and delivers_to, "
            "which mean any of them. Returns at most 20 per call (next_cursor or next_offset gives the next page), each with its "
            "page URL. Text is Hebrew. takes_orders=true means the business "
            "takes orders on Mehamakor (see get_order_menu); walk_in_store "
            "means a walk-in store with opening hours. The filters are the "
            "site's: diet marks, allergens, kashrut, cuisine, service, order "
            "date, open offers. Use them rather than guessing from text."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "maxLength": 200,
                    "description": "Free text over name, description and products, e.g. 'לחם מחמצת'.",
                },
                "category": {
                    "type": "string",
                    "maxLength": 100,
                    "description": "A category name or slug from list_categories.",
                },
                "city": {
                    "type": "string",
                    "maxLength": 100,
                    "description": "Hebrew city name. Businesses located there or delivering there.",
                },
                "region": {
                    "type": "string",
                    "maxLength": 100,
                    "description": "Hebrew region word, e.g. 'הצפון', 'השרון', 'הנגב', 'גוש דן'. Businesses located in its towns.",
                },
                "kosher": {
                    "type": "boolean",
                    "description": "Only businesses with a kashrut certificate on file.",
                },
                "free_delivery": {
                    "type": "boolean",
                    "description": "Only businesses that say a delivery can be free: always, or from an order total they state (given in the business's delivery terms). With city, for that city.",
                },
                "open_saturday": {
                    "type": "boolean",
                    "description": "Only businesses open on Saturday (Shabbat): their opening hours or order hours include Saturday. Businesses that gave no hours are left out.",
                },
                "no_kashrut_certificate": {
                    "type": "boolean",
                    "description": "Only businesses whose owner said they have no kashrut certificate. Businesses that said nothing are left out.",
                },
                "delivery_day": {
                    "type": "string",
                    "enum": list(DELIVERY_DAYS),
                    "description": "Only businesses that deliver on this weekday.",
                },
                "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 20,
                    "description": "How many businesses to return, 1 to 20. Default 10.",
                },
                "offset": OFFSET_SCHEMA,
                "cursor": CURSOR_SCHEMA,  # MEH-4548
                **SEARCH_ARG_SCHEMAS,
            },
            "additionalProperties": False,
        },
        "annotations": _READ_ONLY,
    },
    {
        "name": "get_business",
        "title": "Read one business",
        "_meta": mcp_apps.TOOL_META,
        "description": (
            "Full public details of one business: products and prices, "
            "delivery areas, opening hours, contact links, page URL."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "slug": {
                    "type": "string",
                    "maxLength": 100,
                    "description": "The slug from search_businesses (the last part of the page URL).",
                }
            },
            "required": ["slug"],
            "additionalProperties": False,
        },
        "annotations": _READ_ONLY,
    },
    {
        "name": "list_categories",
        "title": "List categories",
        "description": "Every business category, for the category filter of search_businesses.",
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ_ONLY,
    },
    *mcp_activities.TOOLS,  # MEH-2109: events, group buys, rescue bags, recipes
    *mcp_orders.TOOLS,  # MEH-2109: order menu and price quote (read-only)
    chat_site_knowledge.SITE_INFO_TOOL,  # MEH-4821: how the site works, prices, guides
]

_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "search_businesses": mcp_directory.search_businesses,
    "get_business": mcp_directory.get_business,
    "list_categories": mcp_directory.all_categories,
    **mcp_activities.HANDLERS,
    **mcp_orders.HANDLERS,
    "get_site_info": chat_site_knowledge.site_info,
}


@dataclass(frozen=True)
class McpServer:
    """One MCP server's face: its tools, their handlers and its instructions.
    A handler takes the server's context (the public server: the DB session;
    the owner server: services/mcp_owner_tools.OwnerContext) and the
    arguments. The protocol around them is the SDK's (services/mcp_sdk.py), so
    every server answers alike."""

    tools: list[dict[str, Any]]
    handlers: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]]
    instructions: str
    server_info: dict[str, str] = field(default_factory=lambda: SERVER_INFO)
    # MEH-2109: MCP Apps views (services/mcp_apps.py), uri -> (html, _meta).
    ui_resources: dict[str, tuple[str, dict[str, Any]]] = field(default_factory=dict)
    validators: dict[str, Any] = field(init=False, repr=False, compare=False)
    # Tools marked readOnlyHint: their answers drop null fields (_compact).
    read_only: frozenset[str] = field(init=False, repr=False, compare=False)
    # Tools an MCP Apps card draws: their text leaves out card-only fields.
    card_tools: frozenset[str] = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        # MEH-2109: one compiled validator per tool, built once at import.
        object.__setattr__(
            self,
            "validators",
            {
                tool["name"]: jsonschema_rs.validator_for(tool["inputSchema"])
                for tool in self.tools
            },
        )
        object.__setattr__(
            self,
            "read_only",
            frozenset(
                tool["name"]
                for tool in self.tools
                if (tool.get("annotations") or {}).get("readOnlyHint") is True
            ),
        )
        object.__setattr__(
            self,
            "card_tools",
            frozenset(
                tool["name"]
                for tool in self.tools
                if ((tool.get("_meta") or {}).get("ui") or {}).get("resourceUri")
            ),
        )


PUBLIC_SERVER = McpServer(
    TOOLS, _HANDLERS, INSTRUCTIONS, ui_resources=mcp_apps.PUBLIC_UI_RESOURCES
)


def public_handlers() -> dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]]:
    """The public tools' handlers, for a server that also serves them (the
    customer server, MEH-2109 step 2b). A copy: nobody edits this one."""
    return dict(_HANDLERS)


# A null that is an answer, not a gap: its line in OUTPUT_DOCS says so
# (rule-5a review, 19/12). «spots_left: null» is «no limit», a free event's
# price is null, a product with no available_days sells every day. These
# stay in the answer; a null that only means «none / not stated» goes.
_MEANINGFUL_NULL = re.compile(
    r"no limit|no cap|free|already open|any hour|every day|general fee|"
    r"surprise bag|סגור זמנית|main address|will be gone|removed|not declared|"
    r"for once|one-off|by arrangement|one price|stars only|for a delivery|"
    r"for a pickup|auto_confirm|always_open|not shown|unless it is live|"
    r"several dates",
    re.IGNORECASE,
)


def _null_means_something(docs: dict[str, str], path: str) -> bool:
    """True when the field's doc gives its null a meaning of its own."""
    return bool(_MEANINGFUL_NULL.search(docs.get(path, "")))


def _compact(value: Any, docs: dict[str, str], prefix: str) -> Any:
    """`value` without the null fields of the objects inside it, except a
    field whose doc gives its null a meaning. Lists keep every item. []
    stays: «none» (allergens: []) is not «not declared» (null)."""
    if isinstance(value, dict):
        out = {}
        for key, sub in value.items():
            path = f"{prefix}{key}"
            sub = _compact(sub, docs, f"{path}.")
            if sub is not None or _null_means_something(docs, path):
                out[key] = sub
        return out
    if isinstance(value, list):
        base = f"{prefix[:-1]}[]."
        return [
            _compact(item, docs, base) if isinstance(item, (dict, list)) else item
            for item in value
        ]
    return value


def compact_read_result(tool: str, payload: dict[str, Any]) -> dict[str, Any]:
    """A read-only tool's answer, lighter for the model (Topaz 19/12/2026):
    inside the answer, a null field is left out. A search of nine businesses
    was ~10 KB, much of it null on every card. The answer's own top-level
    fields always stay, so `results: []`, `next_offset: null` still read as
    said, and so does a null whose doc gives it a meaning (spots_left: null =
    no limit). Never for a tool that writes: a preview's null is «will be
    cleared» and must show (preview-then-apply)."""
    docs = OUTPUT_DOCS.get(tool, {})
    return {key: _compact(sub, docs, f"{key}.") for key, sub in payload.items()}


# Topaz 19/12/2026: an answer the model reads is a cost on every call. Over
# this, a tool needs paging or a tighter answer; tests/conftest.py fails any
# tool call in the suite that goes over it, and production logs a warning.
# Claude Code stops at 25,000 tokens; this keeps a wide margin under it.
MAX_RESULT_BYTES = 20_000


# Fields only the MCP Apps card draws (a photo, a map point). The model reads
# the text; the card reads structuredContent, which keeps them (Topaz
# 19/12/2026: a concise answer for the model, MCP Apps' content/structured
# split). An image URL alone is ~130 bytes on every card.
_CARD_ONLY_FIELDS = frozenset({"image", "lat", "lng"})


def _without_card_fields(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            key: _without_card_fields(sub)
            for key, sub in value.items()
            if key not in _CARD_ONLY_FIELDS
        }
    if isinstance(value, list):
        return [_without_card_fields(item) for item in value]
    return value


def _tool_result(
    payload: dict[str, Any], *, is_error: bool, card: bool = False
) -> dict[str, Any]:
    text = json.dumps(
        _without_card_fields(payload) if card else payload, ensure_ascii=False
    )
    if len(text.encode()) > MAX_RESULT_BYTES:
        logger.warning("mcp result over budget bytes=%d", len(text.encode()))
    result: dict[str, Any] = {
        "content": [{"type": "text", "text": text}],
        "isError": is_error,
    }
    if not is_error:
        result["structuredContent"] = payload
    return result


def _schema_error(
    server: McpServer, name: str, arguments: dict[str, Any]
) -> str | None:
    """Every way `arguments` breaks the tool's inputSchema, joined, or None.

    All of them, not the first: a call with an unknown key and a missing
    required one must name both, or the model fixes one and fails again
    (MEH-2109 contract test, unknown key on quote_order).
    """
    validator = server.validators.get(name)
    if validator is None:
        return None
    try:
        parts = []
        for error in validator.iter_errors(arguments):
            where = "/".join(str(part) for part in error.instance_path)
            parts.append(f"{where}: {error.message}" if where else error.message)
    except (ValueError, UnicodeError):
        # jsonschema-rs refuses a value it cannot convert: a list nested
        # past its recursion limit, a lone surrogate. Still a tool error.
        return "arguments could not be read; send plain JSON values"
    if not parts:
        return None
    text = "; ".join(parts)
    # The message quotes the offending value; a 60 KB value would come back
    # whole into the model's context (rule-5a review).
    return text[:ERROR_TEXT_MAX] + ("…" if len(text) > ERROR_TEXT_MAX else "")


class ToolCrash(Exception):
    """A handler crashed; the SDK adapter answers it as a JSON-RPC error."""

    code = INTERNAL_ERROR


def _run_tool(
    server: McpServer, ctx: Any, name: str, arguments: dict[str, Any]
) -> tuple[dict[str, Any] | None, str]:
    """The CallToolResult body (None for a crash) and its outcome word."""
    problem = _schema_error(server, name, arguments)
    if problem is not None:
        return _tool_result({"error": problem}, is_error=True), "input_error"
    try:
        # The result is shaped inside the try: a handler that returns a value
        # JSON cannot hold (a date) is a crash, not an error with its text.
        payload = server.handlers[name](ctx, arguments)
        if name in server.read_only:
            payload = compact_read_result(name, payload)
        return _tool_result(
            payload, is_error=False, card=name in server.card_tools
        ), "ok"
    except ToolInputError as exc:
        # A tool-level error the model can read and correct (spec: isError).
        return _tool_result({"error": str(exc)}, is_error=True), "input_error"
    except Exception:
        # MEH-2109: a crash is a JSON-RPC internal error, never an HTTP 500.
        # logger.exception is ERROR, which Sentry's LoggingIntegration sends.
        logger.exception(
            "mcp tool crashed server=%s tool=%s", server.server_info["name"], name
        )
        return None, "crash"


def call_tool(
    server: McpServer, ctx: Any, name: str, arguments: dict[str, Any]
) -> dict[str, Any]:
    """Run one tool: arguments checked against its inputSchema, then its
    handler, then one log line. Returns a CallToolResult body; raises
    ToolCrash when the handler crashed. The protocol around it (initialize,
    tools/list, versions, JSON-RPC errors) is the SDK's: services/mcp_sdk.py."""
    # OpenAI strict function calling sends null for an optional argument;
    # the schemas read it as absent, as most handlers already did.
    arguments = {key: value for key, value in arguments.items() if value is not None}
    started = time.monotonic()
    result, outcome = _run_tool(server, ctx, name, arguments)
    # Refs MEH-2109 (07/12): which tools assistants use. `name` is one of the
    # server's own handlers (mcp_sdk refuses any other), so the table stays
    # bounded. Never raises.
    agent_usage.record(server.server_info["name"], "tool", name)
    # Refs MEH-2109 (20/12): one question, counted only once the tool ran, so
    # a body the SDK refuses (a batch, a bad Accept header) counts nothing.
    # The family comes from mcp_sdk's ContextVar; None outside a request.
    family = agent_usage.current_family.get()
    if family:
        agent_usage.record(server.server_info["name"], "call", f"{family}:{name}")
    # Never the arguments: a search text or an owner's reply can be personal.
    logger.info(
        "mcp tool call server=%s tool=%s outcome=%s ms=%d",
        server.server_info["name"],
        name,
        outcome,
        (time.monotonic() - started) * 1000,
    )
    if result is None:
        raise ToolCrash(name)
    return result
