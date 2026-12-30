# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_statements (router)
Purpose:  The monthly billing summary (business terms §4 «dispute»): a business
          reads its summaries and receipts and reports a booking that did not
          take place; the admin answers and may lower a charge.
Touches:  billing_statements, billing_adjustments, billable_events (via
          services/billing_report.py); reads billing_receipts (via
          services/billing_receipts.py).
Does NOT: charge anyone, or write a summary (services/billing_month.py). Does
          NOT return personal data: a booking is its item and date.
Related:  app/schemas/billing.py · app/routers/billing.py (the notice, the track)
History:  MEH-3180 (stage 4, 2026-12-24).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer, require_verified_producer
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.routers.billing import (
    _MONTH,  # noqa: PLC2701 — one shape for the month in every billing route
    _month,  # noqa: PLC2701
)
from app.schemas.billing import (
    AdminBillingAnswerIn,
    AdminBillingLowerIn,
    AdminBillingStatementsOut,
    BillingReceiptOut,
    BillingReportIn,
    BillingStatementDetailOut,
    BillingStatementOut,
)
from app.services import billing_receipts, billing_report
from app.services.billing_report import ReportRefused
from app.services.producer_queries import get_producer_or_404

router = APIRouter(tags=["billing"])

_REFUSALS = {
    detail["code"]: detail
    for detail in (
        api_error_detail(
            "billing_report_closed",
            "אי אפשר לדווח על הסיכום הזה. המועד עבר, או שאין בו עמלה.",
        ),
        api_error_detail(
            "billing_report_no_booking",
            "ההזמנה לא נמצאת בסיכום הזה, או שהיא כבר בוטלה.",
        ),
        api_error_detail(
            "billing_report_already_sent",
            "כבר דיווחתם על ההזמנה הזאת.",
        ),
        api_error_detail(
            "billing_report_refund_amount",
            "ההחזר לא יכול להיות גבוה מהסכום של ההזמנה.",
        ),
        api_error_detail(
            "billing_report_not_found",
            "הדיווח לא נמצא.",
        ),
        api_error_detail(
            "billing_report_already_answered",
            "כבר נשלחה תשובה על הדיווח הזה.",
        ),
        api_error_detail(
            "billing_statement_closed",
            "הסיכום כבר נסגר, ואי אפשר לשנות אותו.",
        ),
        api_error_detail(
            "billing_statement_changed",
            "הסכום השתנה מאז שהעמוד נפתח. רעננו ונסו שוב.",
        ),
        api_error_detail(
            "billing_lower_too_much",
            "אי אפשר להוריד יותר ממה שנשאר לתשלום.",
        ),
    )
}


def _report_refusal(exc: ReportRefused) -> HTTPException:
    return HTTPException(
        status_code=404 if exc.code == "billing_report_not_found" else 409,
        detail=_REFUSALS[exc.code],
    )


def _own_statement(
    db: Session, producer: Any, statement_id: UUID, *, lock: bool = False
) -> Any:
    statement = billing_report.own_statement(db, producer.id, statement_id, lock=lock)
    if statement is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("billing_statement_not_found", "הסיכום לא נמצא."),
        )
    return statement


@router.get(
    "/producers/me/billing/statements", response_model=list[BillingStatementOut]
)
@limiter.limit("60/minute")
def my_billing_statements(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return billing_report.list_statements(
        db, get_producer_or_404(db, user.producer_id).id
    )


@router.get(
    "/producers/me/billing/statements/{statement_id}",
    response_model=BillingStatementDetailOut,
)
@limiter.limit("60/minute")
def my_billing_statement(
    request: Request,
    statement_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    statement = _own_statement(
        db, get_producer_or_404(db, user.producer_id), statement_id
    )
    return billing_report.statement_detail(db, statement)


@router.get("/producers/me/billing/receipts", response_model=list[BillingReceiptOut])
@limiter.limit("60/minute")
def my_billing_receipts(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """The receipts Mehamakor issued to this business, newest first."""
    return billing_receipts.list_receipts(
        db, get_producer_or_404(db, user.producer_id).id
    )


@router.post(
    "/producers/me/billing/statements/{statement_id}/reports",
    response_model=BillingStatementDetailOut,
)
@limiter.limit("60/hour")
def report_billed_booking(
    request: Request,
    statement_id: UUID,
    body: BillingReportIn,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Report a booking that did not take place, or money given back for it.
    Once per booking."""
    producer = get_producer_or_404(db, user.producer_id)
    statement = _own_statement(db, producer, statement_id, lock=True)
    try:
        billing_report.report_booking(
            db,
            producer,
            statement,
            body.event_id,
            body.reason,
            refunded=body.refunded_agorot,
        )
    except ReportRefused as exc:
        raise _report_refusal(exc) from None
    return billing_report.statement_detail(db, statement)


def _admin_page(db: Session, month: str | None) -> dict[str, Any]:
    month_ = _month(month)
    return {
        "month": month_.label(),
        "statements": billing_report.admin_statements(db, month_),
        "reports": billing_report.list_open_reports(db),
    }


@router.get("/admin/billing/statements", response_model=AdminBillingStatementsOut)
@limiter.limit("60/minute")
def admin_billing_statements(
    request: Request,
    month: str | None = _MONTH,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _admin_page(db, month)


@router.post("/admin/billing/reports/{report_id}/answer", status_code=204)
@limiter.limit("60/minute")
def admin_answer_billing_report(
    request: Request,
    report_id: UUID,
    body: AdminBillingAnswerIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    try:
        billing_report.answer_report(
            db, report_id, accept=body.accept, answer=body.answer
        )
    except ReportRefused as exc:
        raise _report_refusal(exc) from None


@router.post("/admin/billing/statements/{statement_id}/lower", status_code=204)
@limiter.limit("60/minute")
def admin_lower_billing_statement(
    request: Request,
    statement_id: UUID,
    body: AdminBillingLowerIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    """Take an amount off a sent summary, with a written reason. Never adds."""
    try:
        billing_report.lower_statement(
            db,
            statement_id,
            amount=body.amount_agorot,
            reason=body.reason,
            seen_total=body.seen_total_agorot,
        )
    except ReportRefused as exc:
        raise _report_refusal(exc) from None
