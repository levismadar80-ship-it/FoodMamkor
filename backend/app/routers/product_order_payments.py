"""
Module:   product_order_payments
Purpose:  MEH-3962 — a business logs a payment it got on an order (a deposit,
          the balance) and deletes a mis-typed one. The owner and her order
          staff both may: staff hand orders over and take the cash.
Touches:  DB tables product_order_payments and product_orders (paid_at), via
          services/product_order_payments.py. No outbound message.
Does NOT: take a business id from the request: the order must be one the
          caller may handle (visible_orders), anything else is the same 404.
          Does NOT move money (ADR-042 §5).
Related:  routers/product_order_business.py:83 (_own_order_id and _done, imported),
          routers/product_order_notes.py (the same shape of route)
History:  MEH-3962 (creation, 09/12/2026)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.rate_limit import limiter

# REUSES: routers/product_order_business.py:83 — staff reach exactly the
# orders they may act on; another business's order is a 404. One owner.
from app.routers.product_order_business import _done, _own_order_id
from app.services.product_order_guards import require_product_orders_enabled
from app.schemas.product_order_buy import BusinessOrderOut
from app.schemas.product_order_payments import OrderPaymentIn
from app.services import product_order_payments as payments
from app.services.order_access import OrderAccess, require_order_access

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

_PAYMENT_LIMIT = "240/hour"


@router.post("/{order_id}/payments", response_model=BusinessOrderOut)
@limiter.limit(_PAYMENT_LIMIT)
def add_order_payment(  # noqa: PLR0913 — FastAPI dependencies, not arguments
    request: Request,
    response: Response,
    order_id: UUID,
    body: OrderPaymentIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """One payment the business got. Paid in full marks the order paid."""
    own = _own_order_id(db, order_id, access)
    order = payments.add_payment(
        db,
        own,
        body.amount_agorot,
        body.method,
        body.paid_on,
        access.user.id,
        body.idempotency_key,
    )
    return _done(db, response, order, access)


@router.delete("/{order_id}/payments/{payment_id}", response_model=BusinessOrderOut)
@limiter.limit(_PAYMENT_LIMIT)
def delete_order_payment(  # noqa: PLR0913 — FastAPI dependencies, not arguments
    request: Request,
    response: Response,
    order_id: UUID,
    payment_id: UUID,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Delete a mis-typed payment."""
    own = _own_order_id(db, order_id, access)
    return _done(db, response, payments.delete_payment(db, own, payment_id), access)
