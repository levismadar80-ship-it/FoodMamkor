"""
Module:   product_order_owner_add
Purpose:  The business adds an order it took by phone, WhatsApp or at the
          stall, through the same order form a buyer uses, so every order is
          on one list, one prep list and one count per slot and place.
Touches:  DB through services/product_order_create.py (create_order with
          `owner`) and services/product_order_quote.py (quote_order with
          `for_owner`). No outbound message (product_order_outbox skips an
          owner order).
Does NOT: take a business from anyone but the caller: the body's
          `producer_id` must be the caller's own business, else 404.
          Does NOT ask a phone code, check the phone's standing or the
          business's minimum: the business chose to take this order.
Related:  app/routers/product_order_business.py (the same prefix: the list
          and the moves), app/services/order_access.py (owner or staff)
History:  MEH-4200 (creation; stage 3c of MEH-4157); MEH-4518 (lines not
          on the menu, `free_items`)
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.database import get_db
from app.rate_limit import limiter
from app.services.product_order_guards import require_product_orders_enabled
from app.schemas.product_order_buy import OrderQuoteOut, OwnerOrderCreatedOut
from app.schemas.product_order_owner_add import (  # MEH-4518
    OwnerOrderCreateIn,
    OwnerOrderQuoteIn,
)
from app.services.order_access import OrderAccess, require_order_access
from app.services.product_order_actions import NOT_FOUND_DETAIL
from app.services.product_order_create import create_order
from app.services.product_order_quote import quote_order
from app.services.product_order_state import Actor
from app.services.product_order_views import business_view

router = APIRouter(
    prefix="/producers/me/product-orders/manual",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

NOT_HER_PLACE_DETAIL = api_error_detail(
    "order_not_in_your_scope",
    "אפשר להוסיף רק הזמנות מהסוג או מהמקום שמופיעים אצלכם ברשימה.",
)


def _own_business(access: OrderAccess, producer_id: Any) -> None:
    """The body names a business; it must be the caller's own."""
    if str(producer_id) != str(access.producer_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )


@router.post(
    "", response_model=OwnerOrderCreatedOut, status_code=status.HTTP_201_CREATED
)
@limiter.limit("60/hour")
def add_owner_order(
    request: Request,
    response: Response,
    body: OwnerOrderCreateIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Write the order as the business: born confirmed, `source` "owner".
    A weekly repeat is the buyer's own choice, so it is not started here."""
    _own_business(access, body.producer_id)
    # MEH-4900: a helper adds only what she would then see on her own list.
    if not access.scope.covers(body.fulfilment, body.pickup_location_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=NOT_HER_PLACE_DETAIL
        )
    body = body.model_copy(update={"repeat_weekly": False, "code": None})
    owner = Actor("business", access.user.id)  # type: ignore[arg-type]
    # MEH-4518: lines that are not on the menu ride beside the menu lines.
    created = create_order(
        db, body, access.user, owner=owner, free_items=body.free_items
    )
    response.headers["Cache-Control"] = "no-store"
    return {
        **business_view(db, created.order, owner=access.is_owner),
        "status_token": created.status_token,
    }


@router.post("/quote", response_model=OrderQuoteOut)
@limiter.limit("120/minute")
def quote_owner_order(
    request: Request,
    response: Response,
    body: OwnerOrderQuoteIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """The price before the business adds the order, without the minimum."""
    _own_business(access, body.producer_id)
    response.headers["Cache-Control"] = "no-store"
    return quote_order(db, body, for_owner=True, free_items=body.free_items)
