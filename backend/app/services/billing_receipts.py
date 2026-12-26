# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_receipts
Purpose:  The receipts a business got from Mehamakor, for its billing page.
Touches:  reads billing_receipts, billing_statements.
Does NOT: issue, send or store a document: the receipts provider does. Nothing
          writes a row before one is chosen; its integration adds the writer.
Related:  app/models/billing_accounts.py BillingReceipt ·
          app/services/billing_receipt_details.py (whose name is on them) ·
          app/routers/billing_statements.py.
History:  MEH-3180 (creation, 2026-12-25).
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models.billing_accounts import BillingReceipt, BillingStatement


def list_receipts(db: Session, producer_id: Any) -> list[dict[str, Any]]:
    rows = (
        db.query(BillingReceipt, BillingStatement.month)
        .outerjoin(BillingStatement, BillingStatement.id == BillingReceipt.statement_id)
        .filter(BillingReceipt.producer_id == producer_id)
        .order_by(BillingReceipt.issued_on.desc(), BillingReceipt.created_at.desc())
        .all()
    )
    return [
        {
            "id": receipt.id,
            "kind": receipt.kind,
            "number": receipt.number,
            "issued_on": receipt.issued_on,
            "amount_agorot": receipt.amount_agorot,
            "month": month.strftime("%Y-%m") if month else None,
            "document_url": receipt.document_url,
        }
        for receipt, month in rows
    ]
