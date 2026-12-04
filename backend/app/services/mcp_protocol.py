"""
Module:   mcp_protocol
Purpose:  A stateless Model Context Protocol server over JSON-RPC 2.0, the
          "Streamable HTTP" transport answered with plain JSON: initialize,
          ping, tools/list and tools/call for the directory tools.
Touches:  nothing itself; tools/call runs services/mcp_directory.py and
          services/mcp_activities.py.
Does NOT: hold sessions, stream (SSE), accept batches (removed from the spec
          in 2025-06-18), or expose any write. Routing + rate limit live in
          routers/mcp.py.
Related:  https://modelcontextprotocol.io/specification/2025-11-25/basic/transports
History:  MEH-2109 (creation); owner MCP chunk A (03/12/2026): McpServer, so
          the owner server (routers/mcp_owner.py) shares this protocol. The official `mcp` SDK was checked and
          declined: its HTTP app needs its own lifespan task group in
          main.py (a central component) and cannot carry slowapi's per-route
          limit; the stateless JSON subset the spec allows is this file.
          Core hardening (04/12/2026): arguments checked against each
          inputSchema (jsonschema-rs), a crash answers -32603 and is logged,
          one log line per tool call; the HTTP checks are mcp_transport.py.
"""

import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import jsonschema_rs
from sqlalchemy.orm import Session

from app.schemas.schemas import DELIVERY_DAYS
from app.services import mcp_activities, mcp_directory, mcp_orders
from app.services.mcp_directory import ToolInputError

SUPPORTED_VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26")
SERVER_INFO = {"name": "mehamakor", "title": "מהמקור", "version": "1.2.0"}
INSTRUCTIONS = (
    "Mehamakor (mehamakor.co.il) is a hand-curated Hebrew directory of local "
    "food businesses in Israel: farms, bakeries, home kitchens with a licence, "
    "cheese makers, honey, olive oil and more. Every business was approved by "
    "a person. Besides the businesses it lists their upcoming events, open "
    "group buys, rescue bags of surplus food and recipes. Search in Hebrew for best results (e.g. query 'גבינות', city "
    "'חיפה'). Always give the user the business page URL from the result; "
    "orders and contact happen with the business itself. For a business that "
    "takes orders on the site, get_order_menu shows what can be ordered and "
    "when, and quote_order prices a cart; the order itself is sent on the "
    "business page, where the business approves it and is paid directly."
)

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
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
        "description": (
            "Find approved local food businesses in Israel. All filters are "
            "optional and combine with AND. Returns at most 20, each with its "
            "page URL. Text is Hebrew."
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
                "delivery_day": {
                    "type": "string",
                    "enum": list(DELIVERY_DAYS),
                    "description": "Only businesses that deliver on this weekday.",
                },
                "limit": {"type": "integer", "minimum": 1, "maximum": 20},
            },
            "additionalProperties": False,
        },
        "annotations": _READ_ONLY,
    },
    {
        "name": "get_business",
        "title": "Read one business",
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
]

_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "search_businesses": mcp_directory.search_businesses,
    "get_business": mcp_directory.get_business,
    "list_categories": mcp_directory.all_categories,
    **mcp_activities.HANDLERS,
    **mcp_orders.HANDLERS,
}


@dataclass(frozen=True)
class McpServer:
    """One MCP server's face: its tools, their handlers and its instructions.
    A handler takes the server's context (the public server: the DB session;
    the owner server: services/mcp_owner_tools.OwnerContext) and the
    arguments. The protocol below is shared, so both answer alike."""

    tools: list[dict[str, Any]]
    handlers: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]]
    instructions: str
    server_info: dict[str, str] = field(default_factory=lambda: SERVER_INFO)
    validators: dict[str, Any] = field(init=False, repr=False, compare=False)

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


PUBLIC_SERVER = McpServer(TOOLS, _HANDLERS, INSTRUCTIONS)


def public_handlers() -> dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]]:
    """The public tools' handlers, for a server that also serves them (the
    customer server, MEH-2109 step 2b). A copy: nobody edits this one."""
    return dict(_HANDLERS)


def _error(msg_id: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": code, "message": message}}


def _result(msg_id: Any, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": msg_id, "result": result}


def _initialize(server: McpServer, params: dict[str, Any]) -> dict[str, Any]:
    asked = params.get("protocolVersion")
    version = asked if asked in SUPPORTED_VERSIONS else SUPPORTED_VERSIONS[0]
    return {
        "protocolVersion": version,
        "capabilities": {"tools": {"listChanged": False}},
        "serverInfo": server.server_info,
        "instructions": server.instructions,
    }


def _tool_result(payload: dict[str, Any], *, is_error: bool) -> dict[str, Any]:
    text = json.dumps(payload, ensure_ascii=False)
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


def _run_tool(
    server: McpServer, ctx: Any, msg_id: Any, name: str, arguments: dict[str, Any]
) -> tuple[dict[str, Any], str]:
    """The reply and its outcome word for the log line."""
    problem = _schema_error(server, name, arguments)
    if problem is not None:
        return _result(
            msg_id, _tool_result({"error": problem}, is_error=True)
        ), "input_error"
    try:
        payload = server.handlers[name](ctx, arguments)
    except ToolInputError as exc:
        # A tool-level error the model can read and correct (spec: isError).
        return _result(
            msg_id, _tool_result({"error": str(exc)}, is_error=True)
        ), "input_error"
    except Exception:
        # MEH-2109: a crash is a JSON-RPC internal error, never an HTTP 500.
        # logger.exception is ERROR, which Sentry's LoggingIntegration sends.
        logger.exception(
            "mcp tool crashed server=%s tool=%s", server.server_info["name"], name
        )
        return _error(msg_id, INTERNAL_ERROR, "Internal error"), "crash"
    return _result(msg_id, _tool_result(payload, is_error=False)), "ok"


def _call_tool(
    server: McpServer, ctx: Any, msg_id: Any, params: dict[str, Any]
) -> dict[str, Any]:
    name = params.get("name")
    if not isinstance(name, str) or name not in server.handlers:
        return _error(msg_id, INVALID_PARAMS, f"Unknown tool: {name!r}")
    arguments = params.get("arguments") or {}
    if not isinstance(arguments, dict):
        return _error(msg_id, INVALID_PARAMS, "arguments must be an object")
    # OpenAI strict function calling sends null for an optional argument;
    # the schemas read it as absent, as most handlers already did.
    arguments = {key: value for key, value in arguments.items() if value is not None}
    started = time.monotonic()
    reply, outcome = _run_tool(server, ctx, msg_id, name, arguments)
    # Never the arguments: a search text or an owner's reply can be personal.
    logger.info(
        "mcp tool call server=%s tool=%s outcome=%s ms=%d",
        server.server_info["name"],
        name,
        outcome,
        (time.monotonic() - started) * 1000,
    )
    return reply


def handle_message(
    db: Session,
    message: Any,
    server: McpServer = PUBLIC_SERVER,
    ctx: Any = None,
) -> dict[str, Any] | None:
    """One JSON-RPC message in, its response out (None for a notification).
    `ctx` is what the server's handlers receive; None means the DB session."""
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0":
        return _error(None, INVALID_REQUEST, "Expected one JSON-RPC 2.0 object")
    method = message.get("method")
    if "id" not in message or "method" not in message:
        # A notification (e.g. notifications/initialized), or the client's
        # response to a request we never send: both get 202 and no body.
        return None
    msg_id = message["id"]
    params = message.get("params") or {}
    if not isinstance(method, str) or not isinstance(params, dict):
        return _error(
            msg_id, INVALID_REQUEST, "method must be a string, params an object"
        )
    if method == "tools/call":
        return _call_tool(server, db if ctx is None else ctx, msg_id, params)
    simple: Callable[[], dict[str, Any]] | None = {
        "initialize": lambda: _initialize(server, params),
        "ping": lambda: {},
        "tools/list": lambda: {"tools": server.tools},
    }.get(method)
    if simple is None:
        return _error(msg_id, METHOD_NOT_FOUND, f"Method not found: {method}")
    return _result(msg_id, simple())
