"""
Module:   business_push
Purpose:  MEH-4650 — the switch on the owner's orders page: save, read and
          remove the browser that should hear a new order by Web Push.
Touches:  DB table business_push_subscriptions. No outbound message.
Does NOT: take a business id from the request: every route works on the
          caller's own business (the owner, or active order staff, as
          services/order_access.require_order_access decides). Does NOT send
          (services/business_push.py does, from the order outbox).
Related:  app/services/order_access.py:83 (require_order_access),
          app/limits.py (MAX_PUSH_DEVICES), frontend/components/dashboard/orders/OrdersPushRow.jsx
History:  MEH-4650 (creation, 17/12/2026)
"""

from typing import Any

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.limits import enforce_cap
from app.models.business_push import BusinessPushSubscription
from app.rate_limit import limiter
from app.routers.product_orders import require_product_orders_enabled
from app.schemas.business_push import (
    ENDPOINT_MAX,
    PushEndpoint,
    PushStatusOut,
    PushSubscriptionIn,
)
from app.services.order_access import OrderAccess, require_order_access

router = APIRouter(
    prefix="/producers/me/push-subscription",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

# A phone turns it on once; a few more for a reinstall or a second browser.
_WRITE_LIMIT = "30/hour"


def _find_by_endpoint(db: Session, endpoint: str) -> BusinessPushSubscription | None:
    row: BusinessPushSubscription | None = (
        db.query(BusinessPushSubscription)
        .filter(BusinessPushSubscription.endpoint == endpoint)
        .with_for_update()
        .first()
    )
    return row


def _save_subscription(
    db: Session, access: OrderAccess, body: PushSubscriptionIn
) -> None:
    subscription = {"endpoint": body.endpoint, "keys": body.keys.model_dump()}
    row = _find_by_endpoint(db, body.endpoint)
    if row is not None and row.producer_id == access.producer_id:
        row.subscription = subscription  # type: ignore[assignment]
        row.user_id = access.user.id
        return
    held = (
        db.query(BusinessPushSubscription)
        .filter(BusinessPushSubscription.producer_id == access.producer_id)
        .count()
    )
    enforce_cap(held, "push_devices")
    if row is not None:
        # The same browser, now signed in to another business: it hears the
        # business it was turned on for last. Knowing an endpoint takes the
        # browser itself (it is a secret URL the push service issued).
        row.producer_id = access.producer_id  # type: ignore[assignment]
        row.user_id = access.user.id
        row.subscription = subscription  # type: ignore[assignment]
        return
    db.add(
        BusinessPushSubscription(
            producer_id=access.producer_id,
            user_id=access.user.id,
            endpoint=body.endpoint,
            subscription=subscription,
        )
    )


@router.post("", response_model=PushStatusOut)
@limiter.limit(_WRITE_LIMIT)
def save_push_subscription(
    request: Request,
    response: Response,
    body: PushSubscriptionIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Turn on «התראה על הזמנה חדשה, גם כשהאתר סגור» for this browser."""
    _save_subscription(db, access, body)
    try:
        db.commit()
    except IntegrityError:
        # Two first saves of one browser at once (a double tap): the other
        # one inserted it; this save updates it.
        db.rollback()
        _save_subscription(db, access, body)
        db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {"subscribed": True}


@router.get("", response_model=PushStatusOut)
def read_push_subscription(
    response: Response,
    endpoint: str = Query(..., min_length=1, max_length=ENDPOINT_MAX),
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """Whether this browser hears this business's new orders."""
    found = (
        db.query(BusinessPushSubscription.id)
        .filter(
            BusinessPushSubscription.endpoint == endpoint,
            BusinessPushSubscription.producer_id == access.producer_id,
        )
        .first()
    )
    response.headers["Cache-Control"] = "no-store"
    return {"subscribed": found is not None}


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(_WRITE_LIMIT)
def remove_push_subscription(
    request: Request,
    body: PushEndpoint,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Response:
    """Turn it off for this browser. Only a row of the caller's own business
    is removed; another business's browser is left as it is (204 either
    way, so the answer does not say whether the endpoint exists)."""
    db.query(BusinessPushSubscription).filter(
        BusinessPushSubscription.endpoint == body.endpoint,
        BusinessPushSubscription.producer_id == access.producer_id,
    ).delete(synchronize_session=False)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
