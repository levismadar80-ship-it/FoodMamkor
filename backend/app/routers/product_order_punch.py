# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_punch
Purpose:  «כרטיסייה ללקוחות»: the owner reads and saves the card's settings,
          and the business marks on an order that the gift was handed over.
Touches:  DB tables producer_order_settings (punch_card_*) and product_orders
          (punch_gift_at). One AI check of the gift's text when it changed.
          No message to a customer.
Does NOT: count stamps or hold the rules (services/product_order_punch.py), or
          take a business id from the request: every route works on the
          caller's own business, and another business's order is a 404.
Related:  app/services/mcp_owner_punch_card.py (the same two writes from the
          owner's AI app)
History:  Sapir 26/12/2026 (the Shopify comparison, item 4).
"""

from typing import Any
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
    status,
)
from sqlalchemy.orm import Session

from app.auth import require_producer
from app.database import get_db
from app.models.models import Producer, User
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.schemas.product_order_punch import (
    PunchCardIn,
    PunchCardOut,
    PunchGiftIn,
    PunchGiftOut,
)
from app.services import product_order_actions as actions
from app.services import product_order_punch as punch
from app.services.order_access import OrderAccess, require_order_access, visible_orders
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    order_settings,
    require_product_orders_enabled,
)

me_router = APIRouter(
    prefix="/producers/me/punch-card",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)
orders_router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)


def _card_owner(db: Session, user: User) -> Producer:
    producer = db.get(Producer, user.producer_id) if user.producer_id else None
    if producer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    return producer


@me_router.get("", response_model=PunchCardOut)
@limiter.limit("120/minute")
def get_my_punch_card(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    producer = _card_owner(db, user)
    return punch.settings_view(db, producer.id, order_settings(db, producer.id))


@me_router.put("", response_model=PunchCardOut)
@limiter.limit("30/hour")
def put_my_punch_card(
    request: Request,
    body: PunchCardIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Save the card. While it is on, the number of orders may only go down."""
    producer = _card_owner(db, user)
    return punch.save_card(db, background_tasks, producer, user, body)


def _serves_customer_of(db: Session, order: ProductOrder, access: OrderAccess) -> bool:
    """MEH-4467: a branch hands the gift only to its own customers. The order
    that filled the card may be another branch's, so an order of the same
    customer that this helper sees is enough."""
    if access.scope.covers_order(order):
        return True
    same = db.query(ProductOrder.id).filter(
        ProductOrder.customer_phone == order.customer_phone
    )
    return visible_orders(same, access).first() is not None


@orders_router.post("/{order_id}/punch-gift", response_model=PunchGiftOut)
@limiter.limit("240/hour")
def mark_punch_gift(  # noqa: PLR0913 — FastAPI dependencies, not arguments
    request: Request,
    response: Response,
    order_id: UUID,
    body: PunchGiftIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """The gift for the card this order filled was handed over (or, with
    given=false, the mark is taken back). `order_id` is the card's
    `gift_order_id`, not the order the customer came to collect."""
    # Not `visible_orders`: staff see closed orders for a week, and the order
    # that filled the card is often older. The answer carries only the gift.
    order = (
        db.query(ProductOrder)
        .filter(
            ProductOrder.id == order_id,
            ProductOrder.producer_id == access.producer_id,
        )
        .first()
    )
    if order is None or not _serves_customer_of(db, order, access):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    changed = punch.set_gift_given(db, order, body.given)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    seen = punch.owner_cards(db, access.producer_id, [str(order.customer_phone)])
    return {
        "order_id": order.id,
        "punch_gift_at": order.punch_gift_at,
        "already_given": body.given and not changed,
        "punch_card": seen.get(str(order.customer_phone)),
    }
