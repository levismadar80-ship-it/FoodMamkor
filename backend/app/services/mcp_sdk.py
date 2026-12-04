"""
Module:   mcp_sdk
Purpose:  Runs our MCP servers on the official Python MCP SDK (`mcp` 2.x): the
          SDK speaks the protocol (initialize, tools/list, tools/call, ping,
          both the 2025 handshake era and the 2026-07-28 per-request era, JSON
          errors), our code supplies the tools and the caller's context.
Touches:  nothing itself; a tool call runs the server's handlers through
          services/mcp_protocol.call_tool.
Does NOT: authenticate, rate-limit or check Origin (each router does that
          before it hands the request here, so slowapi and our OAuth checks
          keep applying), or hold sessions: every POST gets a fresh stateless
          session manager, so no lifespan task group is needed in main.py.
Related:  routers/mcp.py · routers/mcp_owner.py · routers/mcp_customer.py ·
          https://py.sdk.modelcontextprotocol.io/run/asgi/ (the documented way
          is a mounted app plus a lifespan; a per-request manager is the
          stateless equivalent that keeps FastAPI's route decorators).
History:  MEH-2109 (04/12/2026): replaces our own JSON-RPC dispatcher.
"""

import logging
import weakref
from typing import Any

import anyio
import mcp_types as types
from mcp_types.version import SUPPORTED_PROTOCOL_VERSIONS
from fastapi import Request
from mcp.server.lowlevel.server import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.shared.exceptions import MCPError
from starlette.responses import Response
from starlette.types import Receive, Scope, Send

from app.services.mcp_protocol import (
    INVALID_PARAMS,
    McpServer,
    ToolCrash,
    call_tool,
)

# The versions the SDK speaks, newest first, from 2025-03-26 on: the first
# with Streamable HTTP, which is the only transport served here. This file is
# the only one that imports the SDK, so an SDK update touches it alone.
SUPPORTED_VERSIONS = tuple(
    v for v in reversed(SUPPORTED_PROTOCOL_VERSIONS) if v >= "2025-03-26"
)

# A fresh manager per request would log "started" / "shutting down" at INFO
# on every call; only their warnings are worth a line.
for _name in ("mcp.server.streamable_http_manager", "mcp.server.streamable_http"):
    logging.getLogger(_name).setLevel(logging.WARNING)

# A tool call is a few hundred bytes; anything near this is not a client.
MAX_BODY_BYTES = 64 * 1024

_CTX_KEY = "mcp_ctx"


def _server_for(server: McpServer) -> Server[Any]:
    tools = [types.Tool.model_validate(tool) for tool in server.tools]

    async def list_tools(
        ctx: Any, params: types.PaginatedRequestParams | None
    ) -> types.ListToolsResult:
        return types.ListToolsResult(tools=tools)

    async def call(
        ctx: Any, params: types.CallToolRequestParams
    ) -> types.CallToolResult:
        request = ctx.request
        tool_ctx = (
            getattr(request.state, _CTX_KEY, None) if request is not None else None
        )
        if params.name not in server.handlers:
            raise MCPError(INVALID_PARAMS, f"Unknown tool: {params.name!r}")
        try:
            # The handlers are synchronous SQLAlchemy: off the event loop.
            result = await anyio.to_thread.run_sync(
                call_tool, server, tool_ctx, params.name, params.arguments or {}
            )
        except ToolCrash as crash:
            raise MCPError(crash.code, "Internal error") from crash
        return types.CallToolResult.model_validate(result)

    info = server.server_info
    return Server(
        info["name"],
        version=info["version"],
        title=info.get("title"),
        instructions=server.instructions,
        on_list_tools=list_tools,
        on_call_tool=call,
    )


# One SDK server per McpServer, built on first use. Keyed by id because
# McpServer holds lists and is not hashable; the weak reference makes sure a
# reused id (a short-lived server in a test) never gets another one's tools.
_SERVERS: dict[int, tuple["weakref.ref[McpServer]", Server[Any]]] = {}


def _sdk(server: McpServer) -> Server[Any]:
    entry = _SERVERS.get(id(server))
    if entry is not None and entry[0]() is server:
        return entry[1]
    built = _server_for(server)
    _SERVERS[id(server)] = (weakref.ref(server), built)
    return built


class _SdkResponse(Response):
    """Hands the raw ASGI request to a fresh stateless SDK manager."""

    def __init__(self, server: Server[Any]) -> None:
        super().__init__()
        self._server = server

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        manager = StreamableHTTPSessionManager(
            app=self._server,
            json_response=True,
            stateless=True,
            max_request_body_size=MAX_BODY_BYTES,
        )
        async with manager.run():
            await manager.handle_request(scope, receive, send)


def serve(request: Request, server: McpServer, ctx: Any) -> Response:
    """The response that answers this MCP request. `ctx` is what the server's
    tool handlers receive (the DB session, or an owner / customer context)."""
    setattr(request.state, _CTX_KEY, ctx)
    return _SdkResponse(_sdk(server))
