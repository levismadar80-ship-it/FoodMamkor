"""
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
History:  owner MCP chunk A (03/12/2026, refs MEH-2109); core hardening
          04/12/2026: transport checks and parsing in services/mcp_transport.py.
"""

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import limiter
from app.services import oauth_server
from app.services.mcp_owner_tools import OWNER_SERVER, OwnerContext
from app.services.mcp_protocol import handle_message
from app.services.mcp_transport import (
    bearer_token,
    connection_key,
    read_message,
    reply_response,
    transport_refusal,
    unauthorized,
)
from app.services.one_time_secret import token_hash

router = APIRouter(tags=["mcp"])


def _owner_unauthorized(invalid: bool) -> Response:
    return unauthorized(
        oauth_server.resource_metadata_url(), oauth_server.SCOPES, invalid
    )


_bearer = bearer_token


@router.post("/mcp/owner", response_model=None)
@limiter.limit("120/minute", key_func=connection_key("mcp-owner"))
async def mcp_owner_post(request: Request, db: Session = Depends(get_db)) -> Response:
    refusal = transport_refusal(request)
    if refusal is not None:
        return refusal
    token = _bearer(request)
    if token is None:
        return _owner_unauthorized(invalid=False)
    session = await run_in_threadpool(oauth_server.owner_session_for_token, db, token)
    if session is None:
        return _owner_unauthorized(invalid=True)
    message = await read_message(request)
    if isinstance(message, Response):
        return message
    ctx = OwnerContext(db=db, session=session)
    reply = await run_in_threadpool(handle_message, db, message, OWNER_SERVER, ctx)
    return reply_response(reply)


@router.get("/mcp/owner", response_model=None)
@limiter.limit("60/minute")
def mcp_owner_get(request: Request) -> Response:
    """No server-sent stream; the spec's answer for that is 405."""
    return Response(status_code=405, headers={"Allow": "POST"})
