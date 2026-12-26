"""
Module:   product_order_practice
Purpose:  POST /producers/me/product-orders/practice: «הזמנת ניסיון», an order
          the owner sends to her own business to see how it works.
Touches:  services/product_order_practice.py, which keeps and sends nothing.
Does NOT: take a business from anyone but the caller: another business's id in
          the body is a 404. Not for order staff: it is the owner's set-up tool.
Related:  app/routers/product_order_offer.py (the order-menu preview it starts
          from), app/routers/product_order_owner_add.py (a real order she adds)
History:  Refs MEH-3746 (creation)
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.auth import require_producer
from app.database import get_db
from app.models.models import User
from app.rate_limit import limiter
from app.schemas.product_order_practice import PracticeOrderIn, PracticeOrderOut
from app.services.product_order_actions import NOT_FOUND_DETAIL
from app.services.product_order_guards import require_product_orders_enabled
from app.services.product_order_practice import run_practice

router = APIRouter(
    prefix="/producers/me/product-orders/practice",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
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
    if not user.producer_id or user.producer_id != body.order.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )
    response.headers["Cache-Control"] = "no-store"
    return run_practice(db, body, user.id)
