"""
Module:   product_order_late (router)
Purpose:  POST /producers/me/product-orders/{order_id}/late — the business says
          a confirmed order runs late and gives the new hour. Owner or staff,
          the same access as every other order move.
Does NOT: hold the rule: app/services/product_order_late.py does.
Related:  app/routers/product_order_edit.py (the same prefix and access)
History:  MEH-4035 (creation)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.schemas.product_order_buy import BusinessOrderOut
from app.schemas.product_order_late import OrderLateIn
from app.services.order_access import OrderAccess, require_order_access, visible_orders
from app.services.product_order_actions import NOT_FOUND_DETAIL
from app.services.product_order_guards import require_product_orders_enabled
from app.services.product_order_late import mark_late
from app.services.product_order_state import Actor
from app.services.product_order_views import business_view

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)


@router.post("/{order_id}/late", response_model=BusinessOrderOut)
@limiter.limit("120/hour")
def mark_order_late(  # noqa: PLR0913 — FastAPI's request, response and deps
    request: Request,
    response: Response,
    order_id: UUID,
    body: OrderLateIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """A later hour on the same day; the buyer is told by email."""
    # REUSES: app/routers/product_order_business.py::_own_order_id — staff see
    # their business's open orders; anything else is the same 404.
    own = visible_orders(
        db.query(ProductOrder.id).filter(ProductOrder.id == order_id), access
    ).first()
    if own is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )
    actor = Actor("business", access.user.id)  # type: ignore[arg-type]
    order = mark_late(db, own[0], actor, body.starts)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)
