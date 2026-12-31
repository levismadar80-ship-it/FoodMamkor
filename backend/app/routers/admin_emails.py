# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3404 PR)
"""
Module:   admin_emails
Purpose:  Admin-only: the emails the site sent in the last 30 days (kind, to
          whom, when, whether each arrived) and «שליחה חוזרת» for one of them.
          Mounted at `/admin/emails`.
Touches:  through services/email_log.py: PostgreSQL email_log + email_events,
          and Resend when an email is sent again.
Does NOT: return an email's subject or words, or show an owner anything.
Related:  app/services/email_log.py (all the logic),
          frontend/app/[locale]/admin/emails/page.jsx (the screen),
          app/routers/admin_whatsapp.py (undelivered WhatsApp messages).
History:  MEH-3404 (creation)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.schemas import EmailLogListOut
from app.services import email_log, email_stops
from app.utils.clock import utc_now

router = APIRouter(prefix="/admin/emails", tags=["admin"])

_REFUSALS: dict[str, tuple[int, dict[str, Any]]] = {
    "not_found": (
        404,
        api_error_detail(
            "email_log_not_found",
            "המייל כבר לא ברשימה. מופיעים בה רק מיילים מ-30 הימים האחרונים.",
        ),
    ),
    "not_allowed": (
        409,
        api_error_detail("email_log_not_resendable", "את המייל הזה אי אפשר לשלוח שוב."),
    ),
    "too_soon": (
        409,
        api_error_detail("email_log_just_resent", "המייל נשלח לפני פחות מעשר דקות."),
    ),
    "unreadable": (
        409,
        api_error_detail(
            "email_log_unreadable",
            "לא הצלחנו לקבל את המייל משירות המיילים, ולכן הוא לא נשלח שוב.",
        ),
    ),
    "failed": (
        409,
        api_error_detail(
            "email_log_resend_failed", "השליחה נכשלה. אפשר לנסות שוב בעוד כמה דקות."
        ),
    ),
}


@router.get("", response_model=EmailLogListOut)
def list_sent_emails(  # noqa: PLR0913 — one argument per query parameter
    q: str | None = Query(None, max_length=254),
    status: Literal["all", "problem"] = "all",
    before: datetime | None = None,
    before_id: UUID | None = None,
    limit: int = Query(50, ge=1, le=100),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """MEH-3404: sent emails, newest first. `q` is a full address, or part of a
    business or account name. `status=problem` keeps those that failed,
    bounced or were marked as spam. `before` + `before_id` page back.
    The first page of the whole list also says how many people stopped the
    emails nobody waits for (MEH-4069)."""
    whole = not q and status == "all" and before is None
    return {
        "stops": email_stops.stops_summary(db, utc_now()) if whole else None,
        "items": email_log.list_emails(
            db,
            q=q,
            problems_only=status == "problem",
            before=before,
            before_id=before_id,
            limit=limit,
        ),
    }


@router.post("/{log_id}/resend", status_code=204)
@limiter.limit("30/hour")
def resend_email(
    request: Request,  # slowapi reads it by introspection
    log_id: UUID,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    """MEH-3404: send this email again to the address it went to. 404 gone,
    409 with the reason otherwise: not a kind that may be sent again, sent in
    the last 10 minutes, or Resend did not give the email back or take it (not
    a 502: the screen hides the reason of every 5xx)."""
    outcome = email_log.resend(db, log_id)
    if outcome != "sent":
        status_code, detail = _REFUSALS[outcome]
        raise HTTPException(status_code=status_code, detail=detail)
