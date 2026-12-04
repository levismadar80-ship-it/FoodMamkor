"""
Module:   mcp (router)
Purpose:  POST /mcp — the public, read-only MCP endpoint AI assistants connect
          to (https://mehamakor.co.il/api/mcp through the Next.js /api rewrite).
Touches:  reads producers and categories through services/mcp_directory.py.
Does NOT: authenticate (nothing here is private), stream, or write. The
          protocol lives in services/mcp_protocol.py.
Related:  services/mcp_protocol.py · docs/MCP.md · producers.py:117 (the
          same catalog under the same per-IP limiter).
History:  MEH-2109 (creation); core hardening 04/12/2026: transport
          checks and body parsing moved to services/mcp_transport.py.
"""

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import limiter
from app.services.mcp_protocol import handle_message
from app.services.mcp_transport import (
    mcp_rate_key,
    mcp_rate_limit,
    read_message,
    reply_response,
    transport_refusal,
)

router = APIRouter(tags=["mcp"])

# DO NOT add a write tool behind this route — it is public and unauthenticated
# by design (MEH-2109: read-only, approved businesses only).


@router.post("/mcp", response_model=None)
# REUSES: backend/app/routers/producers.py:118 — per-IP slowapi limit on a
# public catalog read. One tool call is one request, so 60/min is a full
# conversation's worth and half the catalog's own 120/min.
# MEH-2109 audit item 1: Anthropic's shared egress ranges get 600/min in a
# bucket of their own (services/mcp_transport.py, AI_EGRESS_NETWORKS).
@limiter.limit(mcp_rate_limit, key_func=mcp_rate_key)
async def mcp_post(request: Request, db: Session = Depends(get_db)) -> Response:
    """One JSON-RPC message per POST; the answer is plain JSON (no SSE)."""
    refusal = transport_refusal(request)
    if refusal is not None:
        return refusal
    message = await read_message(request)
    if isinstance(message, Response):
        return message
    # The catalog queries are synchronous SQLAlchemy: off the event loop.
    return reply_response(await run_in_threadpool(handle_message, db, message))


@router.get("/mcp", response_model=None)
@limiter.limit("60/minute")
def mcp_get(request: Request) -> Response:
    """No server-sent stream here; the spec's answer for that is 405."""
    return Response(status_code=405, headers={"Allow": "POST"})
