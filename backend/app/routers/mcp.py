"""
Module:   mcp (router)
Purpose:  POST /mcp — the public, read-only MCP endpoint AI assistants connect
          to (https://mehamakor.co.il/api/mcp through the Next.js /api rewrite).
Touches:  reads producers and categories through services/mcp_directory.py.
Does NOT: authenticate (nothing here is private), stream, or write any
          business data (the only write is a usage count, agent_usage_daily,
          through services/agent_usage.py, refs MEH-2109). The
          protocol is the official SDK's (services/mcp_sdk.py); the tools are
          services/mcp_protocol.py.
Related:  services/mcp_protocol.py · docs/MCP.md · producers.py:117 (the
          same catalog under the same per-IP limiter).
History:  MEH-2109 (creation); core hardening 04/12/2026: transport
          checks and body parsing moved to services/mcp_transport.py; the
          protocol moved to the SDK the same day.
"""

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import limiter
from app.services.mcp_protocol import PUBLIC_SERVER
from app.services.mcp_sdk import serve
from app.services.mcp_transport import transport_refusal

router = APIRouter(tags=["mcp"])

# DO NOT add a write tool behind this route — it is public and unauthenticated
# by design (MEH-2109: read-only, approved businesses only).


@router.post("/mcp", response_model=None)
# REUSES: backend/app/routers/producers.py:118 — per-IP slowapi limit on a
# public catalog read. One tool call is one request, so 60/min is a full
# conversation's worth and half the catalog's own 120/min.
@limiter.limit("60/minute")
async def mcp_post(request: Request, db: Session = Depends(get_db)) -> Response:
    """One JSON-RPC message per POST; the SDK answers it as plain JSON."""
    refusal = transport_refusal(request)
    if refusal is not None:
        return refusal
    return await serve(request, PUBLIC_SERVER, db)


@router.get("/mcp", response_model=None)
@limiter.limit("60/minute")
def mcp_get(request: Request) -> Response:
    """No server-sent stream here; the spec's answer for that is 405."""
    return Response(status_code=405, headers={"Allow": "POST"})
