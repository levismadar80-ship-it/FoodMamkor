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
Related:  routers/product_order_business.py:82 (_own_order_id, the same rule),
          routers/product_order_notes.py (the same shape of route)
History:  MEH-3962 (creation, 09/12/2026)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.routers.product_orders import require_product_orders_enabled
from app.schemas.product_order_buy import BusinessOrderOut
from app.schemas.product_order_payments import OrderPaymentIn
from app.services import product_order_actions as actions
from app.services import product_order_payments as payments
from app.services.order_access import OrderAccess, require_order_access, visible_orders
from app.services.product_order_views import business_view

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

_PAYMENT_LIMIT = "240/hour"


def _own_order_id(db: Session, order_id: UUID, access: OrderAccess) -> Any:
    # REUSES: routers/product_order_business.py:82 — staff reach exactly the
    # orders they may act on; another business's order is a 404.
    found = visible_orders(
        db.query(ProductOrder.id).filter(ProductOrder.id == order_id), access
    ).first()
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    return found[0]


def _done(db: Session, response: Response, order: ProductOrder) -> dict[str, Any]:
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order)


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
        db, own, body.amount_agorot, body.method, body.paid_on, access.user.id
    )
    return _done(db, response, order)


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
    return _done(db, response, payments.delete_payment(db, own, payment_id))
