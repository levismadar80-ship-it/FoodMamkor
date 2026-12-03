"""
guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner MCP PR).
Module:   mcp_owner (router)
Purpose:  POST /mcp/owner — the MCP server a business owner connects to Claude
          or ChatGPT (https://mehamakor.co.il/api/mcp/owner). Every request
          carries an OAuth bearer token; without a valid one the answer is 401
          with the WWW-Authenticate header the MCP authorization spec asks for,
          which is how the AI app discovers where to sign the owner in.
Touches:  oauth_grants (via services/oauth_server.owner_session_for_token); the tools in
          services/mcp_owner_tools.py.
Does NOT: answer without a token (the public, anonymous server is
          routers/mcp.py and stays read-only), or decide anything about the
          token (services/oauth_server.py).
Related:  routers/mcp.py (same transport, same protocol module) ·
          routers/oauth.py · docs/MCP.md «The owner server».
History:  owner MCP chunk A (03/12/2026, refs MEH-2109).
"""

import json

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import get_real_client_ip, limiter
from app.services import oauth_server
from app.services.mcp_owner_tools import OWNER_SERVER, OwnerContext
from app.services.mcp_protocol import PARSE_ERROR, handle_message
from app.services.product_order_create import token_hash

router = APIRouter(tags=["mcp"])

# REUSES: backend/app/routers/mcp.py:27 — the same body cap.
MAX_BODY_BYTES = 64 * 1024


def _unauthorized(invalid: bool) -> Response:
    # RFC 9728 §5.1 + MCP authorization §«Protected Resource Metadata
    # Discovery»: point the client at our metadata and say which scopes.
    challenge = (
        f'Bearer resource_metadata="{oauth_server.resource_metadata_url()}", '
        f'scope="{" ".join(oauth_server.SCOPES)}"'
    )
    if invalid:
        challenge += ', error="invalid_token"'
    return JSONResponse(
        {"error": "invalid_token" if invalid else "unauthorized"},
        status_code=401,
        headers={"WWW-Authenticate": challenge},
    )


def _bearer(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()


def _connection_key(request: Request) -> str:
    """Rate-limit per connection, not per IP: every owner's calls come from
    the few egress IPs of Claude or ChatGPT (rule-5a review). The key is a
    hash, never the token; no token falls back to the IP."""
    token = _bearer(request)
    if token is None:
        return get_real_client_ip(request)
    return "mcp-owner:" + token_hash(token)


def _parse_error() -> JSONResponse:
    return JSONResponse(
        {
            "jsonrpc": "2.0",
            "id": None,
            "error": {"code": PARSE_ERROR, "message": "Parse error"},
        },
        status_code=400,
    )


@router.post("/mcp/owner", response_model=None)
@limiter.limit("120/minute", key_func=_connection_key)
async def mcp_owner_post(request: Request, db: Session = Depends(get_db)) -> Response:
    token = _bearer(request)
    if token is None:
        return _unauthorized(invalid=False)
    session = await run_in_threadpool(oauth_server.owner_session_for_token, db, token)
    if session is None:
        return _unauthorized(invalid=True)
    body = await request.body()
    try:
        if len(body) > MAX_BODY_BYTES:
            raise ValueError("body too large")
        message = json.loads(body)
    except (ValueError, UnicodeDecodeError, RecursionError):
        return _parse_error()
    ctx = OwnerContext(db=db, session=session)
    reply = await run_in_threadpool(handle_message, db, message, OWNER_SERVER, ctx)
    if reply is None:
        return Response(status_code=202)
    status = 400 if reply.get("id") is None and "error" in reply else 200
    return JSONResponse(reply, status_code=status)


@router.get("/mcp/owner", response_model=None)
@limiter.limit("60/minute")
def mcp_owner_get(request: Request) -> Response:
    """No server-sent stream; the spec's answer for that is 405."""
    return Response(status_code=405, headers={"Allow": "POST"})
