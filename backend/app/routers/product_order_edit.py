"""
Module:   product_order_edit (router)
Purpose:  PUT /producers/me/product-orders/{order_id}/lines — the business
          changes what an open order holds (26/12/2026, from Shopify's order
          edit). Owner or staff, the same access as every other order move.
Does NOT: hold the rule: app/services/product_order_edit.py does.
Related:  app/routers/product_order_business.py (the list and the moves, the
          same prefix and access), app/routers/product_order_owner_add.py
History:  Created 26/12/2026 (Shopify ideas thread)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.schemas.product_order_buy import BusinessOrderOut
from app.schemas.product_order_edit import OrderEditIn
from app.services.order_access import OrderAccess, require_order_access, visible_orders
from app.services.product_order_actions import NOT_FOUND_DETAIL
from app.services.product_order_edit import edit_order
from app.services.product_order_guards import require_product_orders_enabled
from app.services.product_order_state import Actor
from app.services.product_order_views import business_view

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)


@router.put("/{order_id}/lines", response_model=BusinessOrderOut)
@limiter.limit("120/hour")
def edit_order_lines(  # noqa: PLR0913 — FastAPI's request, response and deps
    request: Request,
    response: Response,
    order_id: UUID,
    body: OrderEditIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Keep, re-count, remove and add lines; the total moves with them."""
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
    order = edit_order(db, own[0], actor, body)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)
