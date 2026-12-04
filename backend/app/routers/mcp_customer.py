"""
Module:   mcp_customer (router)
Purpose:  POST /mcp/customer — the MCP server a customer connects to Claude or
          ChatGPT to order from Mehamakor businesses inside the chat
          (https://mehamakor.co.il/api/mcp/customer). Every request carries an
          OAuth bearer token of a CUSTOMER grant; without one the answer is 401
          with the WWW-Authenticate header that starts the sign-in.
Touches:  oauth_grants (via services/oauth_server.customer_session_for_token);
          the tools in services/mcp_customer_tools.py.
Does NOT: answer while MCP_CUSTOMER_ENABLED is off (404), accept an owner's
          token (oauth_server filters audience), or decide anything about the
          token itself.
Related:  routers/mcp_owner.py (same shape) · routers/mcp.py (the anonymous
          server) · services/mcp_transport.py · docs/MCP.md «The customer server».
History:  MEH-2109 step 2b (04/12/2026).
"""

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import get_real_client_ip, limiter
from app.services import oauth_server
from app.services.mcp_customer_tools import CUSTOMER_SERVER, CustomerContext
from app.services.mcp_protocol import handle_message
from app.services.mcp_transport import (
    bearer_token,
    read_message,
    reply_response,
    transport_refusal,
    unauthorized,
)
from app.services.product_order_create import token_hash

router = APIRouter(tags=["mcp"])


def _unauthorized(invalid: bool) -> Response:
    return unauthorized(
        oauth_server.resource_metadata_url(oauth_server.CUSTOMER),
        oauth_server.CUSTOMER_SCOPES,
        invalid,
    )


def _connection_key(request: Request) -> str:
    """Per connection, not per IP: every customer's calls come from the few
    egress IPs of Claude or ChatGPT. A hash, never the token."""
    # REUSES: backend/app/routers/mcp_owner.py:_connection_key
    token = bearer_token(request)
    if token is None:
        return get_real_client_ip(request)
    return "mcp-customer:" + token_hash(token)


@router.post("/mcp/customer", response_model=None)
@limiter.limit("120/minute", key_func=_connection_key)
async def mcp_customer_post(
    request: Request, db: Session = Depends(get_db)
) -> Response:
    if not oauth_server.customer_enabled():
        return Response(status_code=404)
    refusal = transport_refusal(request)
    if refusal is not None:
        return refusal
    token = bearer_token(request)
    if token is None:
        return _unauthorized(invalid=False)
    session = await run_in_threadpool(
        oauth_server.customer_session_for_token, db, token
    )
    if session is None:
        return _unauthorized(invalid=True)
    message = await read_message(request)
    if isinstance(message, Response):
        return message
    ctx = CustomerContext(db=db, session=session)
    reply = await run_in_threadpool(handle_message, db, message, CUSTOMER_SERVER, ctx)
    return reply_response(reply)


@router.get("/mcp/customer", response_model=None)
@limiter.limit("60/minute")
def mcp_customer_get(request: Request) -> Response:
    """No server-sent stream; the spec's answer for that is 405."""
    if not oauth_server.customer_enabled():
        return Response(status_code=404)
    return Response(status_code=405, headers={"Allow": "POST"})
