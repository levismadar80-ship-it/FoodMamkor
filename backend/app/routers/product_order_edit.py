"""
Module:   product_order_edit (router)
Purpose:  PUT /producers/me/product-orders/{order_id}/lines — the business
          changes what an open order holds (26/12/2026, from Shopify's order
          edit). Owner or staff, the same access as every other order move.
          POST …/{order_id}/late — «מתעכבים?»: a confirmed order runs late and
          gets a later hour the same day (MEH-4035).
          GET …/{order_id}/free-delivery — the sum that frees its delivery, so
          the form shows the total the server will reach (MEH-4821).
          PUT …/{order_id}/tracking — the tracking number of a parcel that
          already left (MEH-4467).
          POST …/{order_id}/change-request/answer — yes or no to a buyer who
          asked for another time or address (MEH-4467).
Does NOT: hold the rules: app/services/product_order_edit.py,
          app/services/product_order_late.py,
          app/services/product_order_move_request.py and
          app/services/product_order_parcel.py do.
Related:  app/routers/product_order_business.py (the list and the moves, the
          same prefix and access), app/routers/product_order_owner_add.py
History:  Created 26/12/2026 (Shopify ideas thread); MEH-4035 (late)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.services.order_business_reads import _own_order_id
from app.schemas.product_order_buy import (
    BusinessOrderOut,
    ChangeAnswerIn,
    TrackingIn,
)
from app.schemas.product_order_edit import (
    OrderEditIn,
    OrderFreeDeliveryOut,
    OrderLateIn,
)
from app.services.order_access import OrderAccess, require_order_access
from app.services.product_order_edit import edit_order, free_delivery_from
from app.services.product_order_guards import require_product_orders_enabled
from app.services.product_order_late import mark_late
from app.services.product_order_move_request import answer_change
from app.services.product_order_parcel import set_tracking
from app.services.product_order_state import Actor
from app.services.product_order_views import business_view

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)


@router.get("/{order_id}/free-delivery", response_model=OrderFreeDeliveryOut)
@limiter.limit("120/hour")
def order_free_delivery(  # noqa: PLR0913 — FastAPI's request, response and deps
    request: Request,
    response: Response,
    order_id: UUID,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> OrderFreeDeliveryOut:
    """The sum the edit form needs to show what the order will come to."""
    order = db.get(ProductOrder, _own_order_id(db, order_id, access))
    response.headers["Cache-Control"] = "no-store"
    return OrderFreeDeliveryOut(
        free_above_agorot=free_delivery_from(db, order) if order else None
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
    own_id = _own_order_id(db, order_id, access)
    actor = Actor("business", access.user.id)  # type: ignore[arg-type]  # legacy Column annotation
    order = edit_order(db, own_id, actor, body)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)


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
    """A later hour on the same day; the buyer is told."""
    own_id = _own_order_id(db, order_id, access)
    actor = Actor("business", access.user.id)  # type: ignore[arg-type]
    order = mark_late(db, own_id, actor, body.starts)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)


@router.put("/{order_id}/tracking", response_model=BusinessOrderOut)
@limiter.limit("120/hour")
def set_order_tracking(  # noqa: PLR0913 — FastAPI's request, response and deps
    request: Request,
    response: Response,
    order_id: UUID,
    body: TrackingIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Add, correct or take off the number; the buyer sees it on her page."""
    own_id = _own_order_id(db, order_id, access)
    order = set_tracking(db, own_id, body.tracking_number)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)


@router.post("/{order_id}/change-request/answer", response_model=BusinessOrderOut)
@limiter.limit("120/hour")
def answer_change_request(  # noqa: PLR0913 — FastAPI's request, response and deps
    request: Request,
    response: Response,
    order_id: UUID,
    body: ChangeAnswerIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Accept or decline what the buyer asked for; she is told either way."""
    own_id = _own_order_id(db, order_id, access)
    actor = Actor("business", access.user.id)  # type: ignore[arg-type]
    order = answer_change(db, own_id, actor, body.asked_at, body.accept)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)
