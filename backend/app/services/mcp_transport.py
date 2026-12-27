"""
Module:   mcp_transport
Purpose:  The HTTP checks every MCP route here runs before the SDK sees the
          request: the Origin and MCP-Protocol-Version checks the Streamable
          HTTP transport asks for, the bearer token and the 401 challenge.
Touches:  the limiter's storage, for tokens that opened nothing (MEH-4900).
Does NOT: decide whether a token is valid (services/oauth_server.py), limit a
          connection (each route's slowapi decorator) or answer the JSON-RPC method
          (the SDK, services/mcp_sdk.py).
Related:  routers/mcp.py · routers/mcp_owner.py ·
          https://modelcontextprotocol.io/specification/2025-11-25/basic/transports
          («Security Warning»: a present, invalid Origin → 403; «Protocol
          Version Header»: an invalid or unsupported version → 400).
History:  MEH-2109 core hardening (04/12/2026): moved here from the two
          routers. Move to the SDK (04/12/2026): body parsing, the body cap
          and reply shaping went to the SDK.
"""

import logging
import re
from collections.abc import Callable
from urllib.parse import urlsplit

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from limits import parse as parse_limit

from app.config import settings
from app.market import MARKET  # MEH-4443
from app.rate_limit import get_real_client_ip, limiter
from app.services.mcp_protocol import INVALID_REQUEST
from app.services.mcp_sdk import SUPPORTED_VERSIONS
from app.services.one_time_secret import token_hash

logger = logging.getLogger(__name__)

# Generous: the AI apps call from a few addresses that many owners share, and a
# connection that ended sends its old token a few times before it signs in again.
WRONG_TOKEN_LIMIT = "300/minute"
WRONG_TOKENS = "mcp_wrong_token"

# Origins that may send a request with an Origin header. Our own site comes
# first: the WebMCP tool (frontend/components/WebMcpTools.jsx) POSTs to
# /api/mcp from the page, and the browser sends Origin on that POST. The
# /api rewrite forwards it, so the backend sees the site's origin.
SITE_ORIGINS = frozenset(
    {
        f"https://{MARKET.site_domain}",
        f"https://www.{MARKET.site_domain}",
        f"https://staging.{MARKET.site_domain}",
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
    {
        "https://claude.ai",
        "https://chatgpt.com",
        "https://chat.openai.com",
        "https://www.perplexity.ai",
        "https://enterprise.perplexity.ai",
        "https://gemini.google.com",
    }
)
# The MCP Inspector and other local dev tools. A page on localhost is the
# developer's own machine, and neither server trusts a cookie, so a page
# there gains nothing a curl from the same machine would not.
_LOCAL_ORIGIN = re.compile(r"^http://(localhost|127\.0\.0\.1)(:\d{1,5})?$")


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
    # Spec «Protocol Version Header»: an invalid or unsupported version → 400.
    # Since the SDK (04/12/2026) a version we do not speak is refused here,
    # newer ones included: the SDK refuses them too, with a message that
    # depends on the body's era, and this answer names the ones we speak.
    return version in SUPPORTED_VERSIONS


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
    if wrong_tokens_spent(request):
        return JSONResponse({"error": "too many requests"}, status_code=429)
    return None


def bearer_token(request: Request) -> str | None:
    """The token of an `Authorization: Bearer …` header, or None."""
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()


def wrong_tokens_spent(request: Request) -> bool:
    """True when this address sent too many tokens that opened nothing. The
    limit per connection counts a made-up token as a new connection, so those
    are counted here, by address (MEH-4900). Fail-open: a broken counter must
    not close the connector."""
    try:
        return not limiter._limiter.test(
            parse_limit(WRONG_TOKEN_LIMIT), WRONG_TOKENS, get_real_client_ip(request)
        )
    except Exception as e:  # noqa: BLE001 — best-effort, logged
        logger.warning("mcp wrong-token count unavailable: %s", e)
        return False


def count_wrong_token(request: Request) -> None:
    try:
        limiter._limiter.hit(
            parse_limit(WRONG_TOKEN_LIMIT), WRONG_TOKENS, get_real_client_ip(request)
        )
    except Exception as e:  # noqa: BLE001 — best-effort, logged
        logger.warning("mcp wrong-token count unavailable: %s", e)


def connection_key(prefix: str) -> Callable[[Request], str]:
    """A slowapi key per connection, not per IP: every MCP call comes from the
    few egress IPs of Claude or ChatGPT (rule-5a review). The key is a hash,
    never the token; no token falls back to the IP. Shared by the owner and
    customer servers (MEH-2109 step 2b)."""

    def key(request: Request) -> str:
        token = bearer_token(request)
        if token is None:
            return get_real_client_ip(request)
        return f"{prefix}:{token_hash(token)}"

    return key


def unauthorized(metadata_url: str, scopes: tuple[str, ...], invalid: bool) -> Response:
    """401 with the challenge the MCP authorization spec asks for: RFC 9728
    §5.1 + «Protected Resource Metadata Discovery» point the client at our
    metadata and say which scopes."""
    challenge = f'Bearer resource_metadata="{metadata_url}", scope="{" ".join(scopes)}"'
    if invalid:
        challenge += ', error="invalid_token"'
    return JSONResponse(
        {"error": "invalid_token" if invalid else "unauthorized"},
        status_code=401,
        headers={"WWW-Authenticate": challenge},
    )
