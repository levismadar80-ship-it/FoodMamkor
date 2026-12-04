"""
Module:   mcp_transport
Purpose:  The HTTP half every MCP route here shares: the Origin and
          MCP-Protocol-Version checks the Streamable HTTP transport asks for,
          reading one JSON-RPC message from the body, and turning a reply into
          the HTTP response.
Touches:  nothing (pure request/response shaping).
Does NOT: authenticate (routers/mcp_owner.py), rate-limit (each route's
          slowapi decorator) or answer the JSON-RPC method
          (services/mcp_protocol.py).
Related:  routers/mcp.py · routers/mcp_owner.py ·
          https://modelcontextprotocol.io/specification/2025-11-25/basic/transports
          («Security Warning»: a present, invalid Origin → 403; «Protocol
          Version Header»: an invalid or unsupported version → 400).
History:  MEH-2109 core hardening (04/12/2026): moved here from the two
          routers, which each carried the body cap and the parse error.
"""

import ipaddress
import json
import re
from typing import Any
from urllib.parse import urlsplit

from fastapi import Request, Response
from fastapi.responses import JSONResponse

from app.config import settings
from app.rate_limit import get_real_client_ip
from app.services.mcp_protocol import (
    INVALID_REQUEST,
    PARSE_ERROR,
    SUPPORTED_VERSIONS,
)

# A tool call is a few hundred bytes; anything near this is not a client.
MAX_BODY_BYTES = 64 * 1024

# Origins that may send a request with an Origin header. Our own site comes
# first: the WebMCP tool (frontend/components/WebMcpTools.jsx) POSTs to
# /api/mcp from the page, and the browser sends Origin on that POST. The
# /api rewrite forwards it, so the backend sees the site's origin.
SITE_ORIGINS = frozenset(
    {
        "https://mehamakor.co.il",
        "https://www.mehamakor.co.il",
        "https://staging.mehamakor.co.il",
    }
)
# Vercel previews of this project, where the same WebMCP tool runs.
_PREVIEW_ORIGIN = re.compile(
    r"^https://food-mamkor-[a-z0-9-]+-levismadar80-ship-its-projects\.vercel\.app$"
)
# The AI apps' web origins. Not a browser path today (CORS refuses their
# preflight, docs/MCP.md «Browser clients are not supported»); listed so a
# request relayed with their Origin is not refused here. Claude and ChatGPT
# connectors call from their servers and send no Origin, which is served.
AI_APP_ORIGINS = frozenset(
    {"https://claude.ai", "https://chatgpt.com", "https://chat.openai.com"}
)
# The MCP Inspector and other local dev tools. A page on localhost is the
# developer's own machine, and neither server trusts a cookie, so a page
# there gains nothing a curl from the same machine would not.
_LOCAL_ORIGIN = re.compile(r"^http://(localhost|127\.0\.0\.1)(:\d{1,5})?$")
_VERSION = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# MEH-2109 audit item 1: Anthropic's outbound ranges for MCP tool calls,
# documented as stable ("will not change without notice") at
# https://platform.claude.com/docs/en/api/ip-addresses (read 04/12/2026).
# Every Claude user's calls arrive from these, so a 60/min per-IP limit
# would be one budget for all of them. OpenAI publishes its connector ranges
# as a JSON file that changes (openai.com/chatgpt-connectors.json); it is not
# hardcoded here.
AI_EGRESS_NETWORKS = (
    ipaddress.ip_network("160.79.104.0/21"),
    ipaddress.ip_network("153.61.208.0/20"),
)
AI_EGRESS_PER_MINUTE = 600
PUBLIC_PER_MINUTE = 60
_AI_KEY_PREFIX = "ai-egress:"


def is_ai_egress(ip: str) -> bool:
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return any(address in network for network in AI_EGRESS_NETWORKS)


def mcp_rate_key(request: Request) -> str:
    """The caller's IP; an AI vendor's IP goes in a bucket of its own."""
    ip = get_real_client_ip(request)
    return f"{_AI_KEY_PREFIX}{ip}" if is_ai_egress(ip) else ip


def mcp_rate_limit(key: str) -> str:
    # slowapi passes key_func's value to a limit callable whose parameter is
    # named `key` (slowapi/wrappers.py, LimitGroup.__iter__).
    if key.startswith(_AI_KEY_PREFIX):
        return f"{AI_EGRESS_PER_MINUTE}/minute"
    return f"{PUBLIC_PER_MINUTE}/minute"


def _frontend_origin() -> str:
    parts = urlsplit(settings.frontend_url.strip())
    return f"{parts.scheme}://{parts.netloc}"


def _origin_allowed(origin: str) -> bool:
    if origin in SITE_ORIGINS or origin in AI_APP_ORIGINS:
        return True
    if _LOCAL_ORIGIN.match(origin) or _PREVIEW_ORIGIN.match(origin):
        return True
    return origin == _frontend_origin() or origin in settings.cors_origins_list()


def _version_allowed(version: str) -> bool:
    # A version newer than ours is served as our newest, as initialize already
    # answers it: refusing it would break a client that works today. Older
    # than the oldest we speak, or not a version at all, is refused.
    return bool(_VERSION.match(version)) and version >= min(SUPPORTED_VERSIONS)


def transport_refusal(request: Request) -> Response | None:
    """The response that refuses this request at the transport, or None."""
    origin = request.headers.get("origin")
    if origin is not None and not _origin_allowed(origin):
        # MEH-2109: spec MUST (DNS rebinding); a plain 403, no JSON-RPC body.
        return JSONResponse({"error": "origin not allowed"}, status_code=403)
    version = request.headers.get("mcp-protocol-version")
    if version is not None and not _version_allowed(version):
        return JSONResponse(
            {
                "jsonrpc": "2.0",
                "id": None,
                "error": {
                    "code": INVALID_REQUEST,
                    "message": "Unsupported protocol version",
                    "data": {
                        "supported": list(SUPPORTED_VERSIONS),
                        "requested": version[:40],
                    },
                },
            },
            status_code=400,
        )
    return None


def parse_error() -> JSONResponse:
    return JSONResponse(
        {
            "jsonrpc": "2.0",
            "id": None,
            "error": {"code": PARSE_ERROR, "message": "Parse error"},
        },
        status_code=400,
    )


async def read_message(request: Request) -> Any:
    """The body's one JSON value, or a 400 Parse error response."""
    body = await request.body()
    try:
        if len(body) > MAX_BODY_BYTES:
            raise ValueError("body too large")
        return json.loads(body)
    except (ValueError, UnicodeDecodeError, RecursionError):
        return parse_error()


def reply_response(reply: dict[str, Any] | None) -> Response:
    if reply is None:
        return Response(status_code=202)  # notification: accepted, no body
    status = 400 if reply.get("id") is None and "error" in reply else 200
    return JSONResponse(reply, status_code=status)
