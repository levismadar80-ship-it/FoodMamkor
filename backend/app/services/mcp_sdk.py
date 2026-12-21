"""
Module:   mcp_sdk
Purpose:  Runs our MCP servers on the official Python MCP SDK (`mcp` 2.x): the
          SDK speaks the protocol (initialize, tools/list, tools/call, ping,
          both the 2025 handshake era and the 2026-07-28 per-request era, JSON
          errors), our code supplies the tools and the caller's context.
Touches:  nothing itself; a tool call runs the server's handlers through
          services/mcp_protocol.call_tool. Counts each POST by assistant family
          and flushes the counts (services/agent_usage.py, refs MEH-2109).
Does NOT: authenticate, rate-limit or check Origin (each router does that
          before it hands the request here, so slowapi and our OAuth checks
          keep applying), or hold sessions: every POST gets a fresh stateless
          session manager, so no lifespan task group is needed in main.py.
Related:  routers/mcp.py · routers/mcp_owner.py · routers/mcp_customer.py ·
          https://py.sdk.modelcontextprotocol.io/run/asgi/ (the documented way
          is a mounted app plus a lifespan; a per-request manager is the
          stateless equivalent that keeps FastAPI's route decorators).
History:  MEH-2109 (04/12/2026): replaces our own JSON-RPC dispatcher. Rule-5a
          review: any exception is a generic -32603, one version list, the
          response runs its background tasks.
"""

import logging
import weakref
from typing import Any

import anyio
import anyio.to_thread
import mcp_types as types
from mcp_types.version import SUPPORTED_PROTOCOL_VERSIONS
from fastapi import Request
from starlette.requests import ClientDisconnect
from mcp.server.lowlevel.server import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.shared.exceptions import MCPError
from starlette.datastructures import Headers
from starlette.responses import Response
from starlette.types import Message, Receive, Scope, Send

from app.services import agent_usage
from app.services.agent_usage import agent_family
from app.services.mcp_apps import APP_MIME_TYPE, EXTENSION_ID
from app.services.mcp_protocol import (
    SERVER_ICONS,
    SERVER_WEBSITE,
    INTERNAL_ERROR,
    INVALID_PARAMS,
    McpServer,
    ToolCrash,
    call_tool,
)
from app.services.mcp_output_docs import output_schema

logger = logging.getLogger(__name__)

# Every version the SDK speaks, newest first. One list: initialize
# negotiates from it (the SDK, 2024-11-05 included), the MCP-Protocol-Version
# header is checked against it (mcp_transport) and the server card lists it.
# This file is the only one that imports the SDK, so an SDK update touches it
# alone.
SUPPORTED_VERSIONS = tuple(reversed(SUPPORTED_PROTOCOL_VERSIONS))

# A fresh manager per request would log "started" / "shutting down" at INFO
# on every call; only their warnings are worth a line.
for _name in ("mcp.server.streamable_http_manager", "mcp.server.streamable_http"):
    logging.getLogger(_name).setLevel(logging.WARNING)

# A tool call is a few hundred bytes; anything near this is not a client.
MAX_BODY_BYTES = 64 * 1024

_CTX_KEY = "mcp_ctx"


def _with_annotation_title(tool: dict[str, Any]) -> dict[str, Any]:
    """MEH-4362: the Claude directory's form reads the display name from
    `annotations.title` and flags every tool without one; the spec's top-level
    `title` is not enough for it. One copy at the edge, so a tool written with
    only its `title` cannot miss it."""
    annotations = {**(tool.get("annotations") or {})}
    annotations.setdefault("title", tool.get("title"))
    # 08/12 (MEH-2109): every field the tool returns, described
    # (services/mcp_output_docs.py), so an app never guesses from a name.
    return {
        **tool,
        "annotations": annotations,
        "outputSchema": output_schema(tool["name"]),
    }


def listed_tools(server: McpServer) -> list[types.Tool]:
    """The tools exactly as tools/list sends them, for every server."""
    return [
        types.Tool.model_validate(_with_annotation_title(tool)) for tool in server.tools
    ]


def chosen_tools(
    server: McpServer, tools: list[types.Tool], wanted: str | None
) -> list[types.Tool]:
    """Topaz 19/12/2026: a client that has no tool search loads every
    definition up front, so the server URL can ask for fewer, as GitHub's
    server does: `?tools=read` lists only the read-only tools, `?tools=a,b`
    only those names. No `tools` lists them all. Only the listing changes:
    a call still reaches any tool, so an old saved call keeps working."""
    if not wanted:
        return tools
    if wanted.strip() == "read":
        return [t for t in tools if t.name in server.read_only]
    names = {name.strip() for name in wanted.split(",")}
    return [t for t in tools if t.name in names] or tools


def _server_for(server: McpServer) -> Server[Any]:
    tools = listed_tools(server)

    async def list_tools(
        ctx: Any, params: types.PaginatedRequestParams | None
    ) -> types.ListToolsResult:
        request = getattr(ctx, "request", None)
        wanted = request.query_params.get("tools") if request is not None else None
        return types.ListToolsResult(tools=chosen_tools(server, tools, wanted))

    async def call(
        ctx: Any, params: types.CallToolRequestParams
    ) -> types.CallToolResult:
        request = ctx.request
        if request is None:
            # serve() always runs inside our routers; no request = no context,
            # and a tool never runs without one. Logged, because Sentry drops
            # the MCPError itself (app/sentry.py, «mcp-protocol-answer»).
            logger.error(
                "mcp call without a request server=%s", server.server_info["name"]
            )
            raise MCPError(INTERNAL_ERROR, "Internal error")
        tool_ctx = getattr(request.state, _CTX_KEY)
        if params.name not in server.handlers:
            raise MCPError(INVALID_PARAMS, f"Unknown tool: {params.name!r}")
        try:
            # The handlers are synchronous SQLAlchemy: off the event loop.
            result = await anyio.to_thread.run_sync(
                call_tool, server, tool_ctx, params.name, params.arguments or {}
            )
            return types.CallToolResult.model_validate(result)
        except ToolCrash as crash:
            raise MCPError(crash.code, "Internal error") from crash
        except Exception as exc:
            # Rule-5a review: anything else would reach the SDK, which answers
            # the 2025 era with str(exc) as the message. Never our internals.
            logger.exception(
                "mcp call failed server=%s tool=%s",
                server.server_info["name"],
                params.name,
            )
            raise MCPError(INTERNAL_ERROR, "Internal error") from exc

    info = server.server_info
    built: Server[Any] = Server(
        info["name"],
        version=info["version"],
        title=info.get("title"),
        # MEH-2109: the logo, so a client shows it instead of a letter.
        website_url=SERVER_WEBSITE,
        icons=[types.Icon.model_validate(icon) for icon in SERVER_ICONS],
        instructions=server.instructions,
        on_list_tools=list_tools,
        on_call_tool=call,
        **_ui_handlers(server),
    )
    if server.ui_resources:
        built.extensions[EXTENSION_ID] = {"mimeTypes": [APP_MIME_TYPE]}
    return built


def _ui_handlers(server: McpServer) -> dict[str, Any]:
    """MEH-2109: resources/list and resources/read for the MCP Apps views
    (services/mcp_apps.py). A server without views lists no resources."""
    if not server.ui_resources:
        return {}
    listed = [
        types.Resource(
            uri=uri, name=uri.rsplit("/", 1)[-1], mime_type=APP_MIME_TYPE, _meta=meta
        )
        for uri, (_, meta) in server.ui_resources.items()
    ]

    async def list_resources(
        ctx: Any, params: types.PaginatedRequestParams | None
    ) -> types.ListResourcesResult:
        return types.ListResourcesResult(resources=listed)

    async def read_resource(
        ctx: Any, params: types.ReadResourceRequestParams
    ) -> types.ReadResourceResult:
        entry = server.ui_resources.get(str(params.uri))
        if entry is None:
            raise MCPError(INVALID_PARAMS, f"Unknown resource: {params.uri!r}")
        html, meta = entry
        return types.ReadResourceResult(
            contents=[
                types.TextResourceContents(
                    uri=str(params.uri), mime_type=APP_MIME_TYPE, text=html, _meta=meta
                )
            ]
        )

    return {"on_list_resources": list_resources, "on_read_resource": read_resource}


# One SDK server per McpServer, built on first use. Keyed by id because
# McpServer holds lists and is not hashable; the weak reference makes sure a
# reused id (a short-lived server in a test) never gets another one's tools.
_SERVERS: dict[int, tuple["weakref.ref[McpServer]", Server[Any]]] = {}


def _sdk(server: McpServer) -> Server[Any]:
    entry = _SERVERS.get(id(server))
    if entry is not None and entry[0]() is server:
        return entry[1]
    for key in [k for k, (ref, _) in _SERVERS.items() if ref() is None]:
        del _SERVERS[key]
    built = _server_for(server)
    _SERVERS[id(server)] = (weakref.ref(server), built)
    return built


class _SdkResponse(Response):
    """Hands the ASGI request to a fresh stateless SDK manager, with the body
    the route already read replayed as the first `receive` message."""

    def __init__(self, server: Server[Any], body: bytes) -> None:
        super().__init__()
        self._server = server
        self._body = body

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # Refs MEH-2109: counts for the admin card «סוכני AI באתר»: the POST
        # by assistant family and (12/12) an initialize. Each question is
        # counted by mcp_protocol.call_tool once the tool ran (20/12).
        # In memory only; never raises.
        user_agent = Headers(scope=scope).get("user-agent")
        family = agent_family(user_agent)
        # Classify this request and its tool tasks for analytics only.
        token = agent_usage.current_family.set(family)
        try:
            agent_usage.record_mcp_post(self._server.name, family, self._body)
            # MCP outage 07/12/2026: the SDK reads the body from `receive` itself.
            # When anything upstream already consumed it — on production that is
            # sentry-sdk's FastAPI integration, which reads the JSON body for its
            # event — the SDK's read waited for a message that never comes, until
            # the client hung up, holding its bulkhead slot the whole time. The
            # body is read once by the route (Starlette caches it on the Request)
            # and replayed here; later reads fall through to the real `receive`
            # (a disconnect). Starlette's documented pattern for a body that has
            # to be read twice.
            replayed = False

            async def replay() -> Message:
                nonlocal replayed
                if not replayed:
                    replayed = True
                    return {
                        "type": "http.request",
                        "body": self._body,
                        "more_body": False,
                    }
                return await receive()

            manager = StreamableHTTPSessionManager(
                app=self._server,
                json_response=True,
                stateless=True,
                max_request_body_size=MAX_BODY_BYTES,
            )
            async with manager.run():
                await manager.handle_request(scope, replay, send)
        finally:
            agent_usage.current_family.reset(token)
        # The answer is sent; write the buffered counts if a minute has passed.
        await anyio.to_thread.run_sync(agent_usage.flush_if_due)
        # Starlette's Response.__call__ runs the attached background tasks
        # (FastAPI puts its dependency cleanup there); this override must too.
        if self.background is not None:
            await self.background()


async def serve(request: Request, server: McpServer, ctx: Any) -> Response:
    """The response that answers this MCP request. `ctx` is what the server's
    tool handlers receive (the DB session, or an owner / customer context)."""
    setattr(request.state, _CTX_KEY, ctx)
    try:
        body = await request.body()
    except ClientDisconnect:
        # The caller already hung up: nobody reads the answer. A quiet 400,
        # not a 500 and a Sentry event per abandoned call.
        return Response(status_code=400)
    return _SdkResponse(_sdk(server), body)
