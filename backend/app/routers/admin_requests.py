# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   admin_requests
Purpose:  The admin screen «פניות»: what people wrote to us through a form or
          on WhatsApp and waits for an answer, and the mark that it was given.
Touches:  contact_messages.answered_at, inbound_messages.human_replied.
Does NOT: answer the person (the admin does, by mail or WhatsApp), or list the
          queues that have a decision of their own (services/admin_waiting.py).
Related:  services/request_inbox.py · frontend/app/[locale]/admin/requests/page.js.
History:  MEH-4467 (creation, Sapir 29/12/2026).
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.admin_requests import AdminRequestMark, AdminRequestOut
from app.services import request_inbox

router = APIRouter(prefix="/admin/requests", tags=["admin"])


@router.get("", response_model=list[AdminRequestOut])
@limiter.limit("60/minute")
def list_requests(
    request: Request,
    state: Literal["waiting", "answered"] = "waiting",
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AdminRequestOut]:
    return request_inbox.listing(db, answered=state == "answered")


@router.post("/answered", status_code=204)
@limiter.limit("120/minute")
def mark_answered(
    request: Request,
    body: AdminRequestMark,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Response:
    if not request_inbox.set_answered(
        db, body.source, body.ids, answered=body.answered
    ):
        raise HTTPException(
            status_code=404,
            detail=api_error_detail(
                "admin_request_gone", "הפנייה כבר לא קיימת. רעננו את הדף."
            ),
        )
    return Response(status_code=204)
