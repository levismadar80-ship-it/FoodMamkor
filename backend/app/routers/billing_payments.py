# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_payments (router)
Purpose:  The admin sees what each business owes and writes down a payment that
          arrived: its amount, day and way (MEH-3180).
Touches:  billing_account_entries, billing_payment_requests (through
          services/billing_payments.py).
Does NOT: take a payment, or hear from a payment company
          (services/billing_provider.py). Every write answers 409 while
          pricing.payments_are_open() is False.
Related:  app/schemas/billing.py · app/routers/billing_statements.py.
History:  MEH-3180 (creation, 2026-12-29).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.billing import AdminAccountOut, AdminPaymentIn
from app.services import billing_payments
from app.services.billing_payments import Payment, PaymentRefused

router = APIRouter(tags=["billing"])

_REFUSALS = {
    detail["code"]: detail
    for detail in (
        api_error_detail(
            "billing_payments_closed", "התשלומים עוד לא נפתחו, ואי אפשר לרשום תשלום."
        ),
        api_error_detail("billing_payment_future", "תאריך התשלום לא יכול להיות בעתיד."),
        api_error_detail(
            "billing_payment_nothing_charged", "בית העסק הזה עוד לא חויב."
        ),
        api_error_detail(
            "billing_payment_reference_used",
            "מספר האסמכתא הזה כבר רשום על תשלום אחר.",
        ),
        api_error_detail(
            "billing_payment_already_written",
            "התשלום הזה כבר רשום, ולא נרשם שוב.",
        ),
        api_error_detail("billing_payment_not_found", "התשלום לא נמצא."),
    )
}


def _payment_refusal(exc: PaymentRefused) -> HTTPException:
    return HTTPException(
        status_code=404 if exc.code == "billing_payment_not_found" else 409,
        detail=_REFUSALS[exc.code],
    )


@router.get("/admin/billing/accounts", response_model=list[AdminAccountOut])
@limiter.limit("60/minute")
def admin_billing_accounts(
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return billing_payments.list_accounts(db)


@router.post("/admin/billing/accounts/{producer_ref}/payments", status_code=204)
@limiter.limit("60/minute")
def admin_record_billing_payment(
    request: Request,
    producer_ref: UUID,
    body: AdminPaymentIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    """Write down a payment that arrived. The same one again changes nothing,
    and the answer says so."""
    try:
        _, new = billing_payments.record_payment(
            db,
            producer_ref,
            Payment(body.amount_agorot, body.paid_on, body.way, body.reference),
        )
        if not new:
            raise PaymentRefused("billing_payment_already_written")
    except PaymentRefused as exc:
        raise _payment_refusal(exc) from None
    db.commit()


@router.post("/admin/billing/payments/{payment_id}/reverse", status_code=204)
@limiter.limit("60/minute")
def admin_reverse_billing_payment(
    request: Request,
    payment_id: UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> None:
    """Take back a payment that was written by mistake. Its row stays."""
    try:
        billing_payments.reverse_payment(db, payment_id)
    except PaymentRefused as exc:
        raise _payment_refusal(exc) from None
    db.commit()
