"""
Module:   mcp (router)
Purpose:  POST /mcp — the public, read-only MCP endpoint AI assistants connect
          to (https://mehamakor.co.il/api/mcp through the Next.js /api rewrite).
Touches:  reads producers and categories through services/mcp_directory.py.
Does NOT: authenticate (nothing here is private), stream, or write. The
          protocol lives in services/mcp_protocol.py.
Related:  services/mcp_protocol.py · docs/MCP.md · producers.py:117 (the
          same catalog under the same per-IP limiter).
History:  MEH-2109 (creation).
"""

import json

from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import limiter
from app.services.mcp_protocol import PARSE_ERROR, handle_message

router = APIRouter(tags=["mcp"])

# A tool call is a few hundred bytes; anything near this is not a client.
MAX_BODY_BYTES = 64 * 1024

# DO NOT add a write tool behind this route — it is public and unauthenticated
# by design (MEH-2109: read-only, approved businesses only).


@router.post("/mcp", response_model=None)
# REUSES: backend/app/routers/producers.py:118 — per-IP slowapi limit on a
# public catalog read. One tool call is one request, so 60/min is a full
# conversation's worth and half the catalog's own 120/min.
@limiter.limit("60/minute")
async def mcp_post(request: Request, db: Session = Depends(get_db)) -> Response:
    """One JSON-RPC message per POST; the answer is plain JSON (no SSE)."""
    body = await request.body()
    try:
        if len(body) > MAX_BODY_BYTES:
            raise ValueError("body too large")
        message = json.loads(body)
    except (ValueError, UnicodeDecodeError, RecursionError):
        return JSONResponse(
            {
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": PARSE_ERROR, "message": "Parse error"},
            },
            status_code=400,
        )
    # The catalog queries are synchronous SQLAlchemy: off the event loop.
    reply = await run_in_threadpool(handle_message, db, message)
    if reply is None:
        return Response(status_code=202)  # notification: accepted, no body
    status = 400 if reply.get("id") is None and "error" in reply else 200
    return JSONResponse(reply, status_code=status)


@router.get("/mcp", response_model=None)
@limiter.limit("60/minute")
def mcp_get(request: Request) -> Response:
    """No server-sent stream here; the spec's answer for that is 405."""
    return Response(status_code=405, headers={"Allow": "POST"})
