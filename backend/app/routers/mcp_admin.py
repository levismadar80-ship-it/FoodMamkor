"""
Module:   mcp_admin (router)
Purpose:  POST /mcp/admin — the MCP server Sapir connects to Claude so a
          thread can read (and later, after her confirmation, do) admin work
          without driving her Chrome (the site's /api/mcp/admin).
          Every request carries an OAuth bearer token of an ADMIN grant;
          without one the answer is 401 with the WWW-Authenticate header that
          starts the sign-in.
Touches:  oauth_grants (via services/oauth_server.admin_session_for_token);
          the tools in services/mcp_admin_tools.py.
Does NOT: answer while MCP_ADMIN_ENABLED is off (404), accept an owner's or
          a customer's token (oauth_server filters audience), or decide
          anything about the token, the role or the passkey itself.
Related:  routers/mcp_customer.py (same shape) · services/mcp_transport.py ·
          docs/MCP.md «The admin server».
History:  admin MCP chunk 1 (10/12/2026, refs MEH-2109).
"""

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import limiter
from app.services import oauth_server
from app.services.mcp_admin_tools import ADMIN_SERVER, AdminContext
from app.services.mcp_sdk import serve
from app.services.mcp_transport import (
    bearer_token,
    connection_key,
    count_wrong_token,
    transport_refusal,
    unauthorized,
)

router = APIRouter(tags=["mcp"])


def _admin_unauthorized(invalid: bool) -> Response:
    return unauthorized(
        oauth_server.resource_metadata_url(oauth_server.ADMIN),
        oauth_server.ADMIN_SCOPES,
        invalid,
    )


@router.post("/mcp/admin", response_model=None)
# REUSES: backend/app/routers/mcp_customer.py — per-connection limit.
@limiter.limit("120/minute", key_func=connection_key("mcp-admin"))
async def mcp_admin_post(request: Request, db: Session = Depends(get_db)) -> Response:
    if not oauth_server.admin_enabled():
        # Off ends every admin connection, not just this request.
        await run_in_threadpool(oauth_server.end_admin_connections_if_off, db)
        return Response(status_code=404)
    refusal = transport_refusal(request)
    if refusal is not None:
        return refusal
    token = bearer_token(request)
    if token is None:
        return _admin_unauthorized(invalid=False)
    session = await run_in_threadpool(oauth_server.admin_session_for_token, db, token)
    if session is None:
        count_wrong_token(request)  # MEH-4900
        return _admin_unauthorized(invalid=True)
    return await serve(request, ADMIN_SERVER, AdminContext(db=db, session=session))


@router.get("/mcp/admin", response_model=None)
@limiter.limit("60/minute")
def mcp_admin_get(request: Request) -> Response:
    """No server-sent stream; the spec's answer for that is 405."""
    if not oauth_server.admin_enabled():
        return Response(status_code=404)
    return Response(status_code=405, headers={"Allow": "POST"})
