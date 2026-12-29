"""
Module:   product_order_practice
Purpose:  POST /producers/me/product-orders/practice: «הזמנת ניסיון», an order
          the owner sends to her own business to see how it works.
Touches:  services/product_order_practice.py, which keeps and sends nothing.
Does NOT: take a business from anyone but the caller: another business's id in
          the body is a 404. Not for order staff: it is the owner's set-up tool.
Related:  app/routers/product_order_offer.py (the order-menu preview it starts
          from), app/routers/product_order_owner_add.py (a real order she adds)
History:  MEH-4882 (creation)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.auth import require_producer
from app.database import get_db
from app.models.models import User
from app.rate_limit import limiter
from app.schemas.product_order_buy import OrderQuoteIn, OrderQuoteOut
from app.schemas.product_order_practice import PracticeOrderIn, PracticeOrderOut
from app.services.product_order_actions import NOT_FOUND_DETAIL
from app.services.product_order_guards import require_product_orders_enabled
from app.services.product_order_practice import run_practice
from app.services.product_order_quote import quote_order

router = APIRouter(
    prefix="/producers/me/product-orders/practice",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)


def _refuse_another_business(user: User, producer_id: UUID) -> None:
    """The body names a business; it must be the caller's own."""
    if not user.producer_id or user.producer_id != producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )


@router.post("", response_model=PracticeOrderOut)
@limiter.limit("120/hour")
def practice_order(
    request: Request,
    response: Response,
    body: PracticeOrderIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Both sides of the practice order after the steps sent."""
    _refuse_another_business(user, body.order.producer_id)
    response.headers["Cache-Control"] = "no-store"
    return run_practice(db, body, user.id)


@router.post("/quote", response_model=OrderQuoteOut)
@limiter.limit("120/minute")
def quote_practice_order(
    request: Request,
    response: Response,
    body: OrderQuoteIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The price as a buyer sees it, the minimum included, also while ordering
    is off (the public quote answers 404 then)."""
    _refuse_another_business(user, body.producer_id)
    response.headers["Cache-Control"] = "no-store"
    return quote_order(db, body, practice=True)
