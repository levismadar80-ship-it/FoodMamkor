# guard-ok: new module; Sapir adds this file to [tool.mypy].files (backend/pyproject.toml is edit-denied for CC)
"""
Module:   admin_approvals
Purpose:  GET /admin/approvals: everything that waits for the admin, one list.
Does NOT: decide. The screen calls the route each kind already has, so the
          gates, the emails and the «handled meanwhile» answers stay in one
          place.
Related:  services/approval_queue.py (the list and its order).
History:  MEH-2359 (creation).
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.admin_approvals import ApprovalQueueOut
from app.services.approval_queue import waiting

router = APIRouter(prefix="/admin", tags=["admin-approvals"])


@router.get("/approvals", response_model=ApprovalQueueOut)
@limiter.limit("60/minute")
def list_approvals(
    request: Request,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ApprovalQueueOut:
    items = waiting(db)
    return ApprovalQueueOut(total=len(items), items=items)
