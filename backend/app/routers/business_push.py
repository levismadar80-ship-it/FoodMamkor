"""
Module:   business_push
Purpose:  MEH-4650 — the switch on the owner's orders page: save, read and
          remove the browser that should hear a new order by Web Push.
Touches:  DB table business_push_subscriptions. One outbound push: /test, to
          the browser that asked.
Does NOT: take a business id from the request: every route works on the
          caller's own business (the owner, or active order staff, as
          services/order_access.require_order_access decides), except
          /sign-out, which knows only the browser. Does NOT announce an
          order (services/business_push.py does, from the outbox).
Related:  app/services/order_access.py:83 (require_order_access),
          app/limits.py (MAX_PUSH_DEVICES), frontend/components/dashboard/orders/OrdersPushRow.jsx
History:  MEH-4650 (creation, 17/12/2026); MEH-4882 (27/12: /test);
          MEH-4650 (27/12: /sign-out)
"""

import hashlib
import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.database import get_db
from app.limits import enforce_cap
from app.models.business_push import BusinessPushSubscription
from app.models.models import Producer
from app.rate_limit import limiter
from app.services.product_order_guards import require_product_orders_enabled
from app.schemas.business_push import (
    ENDPOINT_MAX,
    PushEndpoint,
    PushSignOut,
    PushStatusOut,
    PushSubscriptionIn,
)
from app.services.business_push import eligible_subscriptions, push_test
from app.services.order_access import OrderAccess, require_order_access
from app.services.push import PUSH_GONE, PUSH_SENT

router = APIRouter(
    prefix="/producers/me/push-subscription",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

# A phone turns it on once; a few more for a reinstall or a second browser.
_WRITE_LIMIT = "30/hour"
# Each one shows a notification: enough to fix a setting and try again.
_TEST_LIMIT = "5/hour"
TEST_FAILED_DETAIL = api_error_detail(
    "push_test_failed", "לא הצלחנו לשלוח התראת ניסיון. נסו שוב."
)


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
    # Serialize saves for this business before counting its devices. Locks on
    # distinct endpoint rows (or on no rows) cannot enforce the shared cap.
    (
        db.query(Producer.id)
        .filter(Producer.id == access.producer_id)
        .with_for_update()
        .one()
    )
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
    # A saved endpoint whose owner/staff access ended will not receive a
    # push. Report the same eligibility the sender uses, not row existence.
    scoped = eligible_subscriptions(db, access.producer_id).with_entities(
        BusinessPushSubscription.endpoint
    )
    if endpoint.startswith("sha256:"):
        # The current browser sends a digest, not its capability URL, in GET.
        # The business-scoped set is capped; compare in Python for portability.
        digest = endpoint.removeprefix("sha256:")
        subscribed = bool(re.fullmatch(r"[0-9a-f]{64}", digest)) and any(
            hashlib.sha256(value.encode("utf-8")).hexdigest() == digest
            for (value,) in scoped.all()
        )
    else:
        # Keep compatibility with existing clients that send the endpoint.
        subscribed = (
            scoped.filter(BusinessPushSubscription.endpoint == endpoint).first()
            is not None
        )
    response.headers["Cache-Control"] = "no-store"
    return {"subscribed": subscribed}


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


@router.post("/test", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(_TEST_LIMIT)
def send_test_push(
    request: Request,
    body: PushEndpoint,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Response:
    """«שליחת התראת ניסיון למכשיר הזה»: one push to this browser. Another
    business's browser gets the same answer as a failed send, so it does not
    say whether the endpoint exists. 410 = the push service no longer knows
    her browser: the page drops the dead subscription, so turning the switch on
    makes a new one. No order, email or WhatsApp."""
    outcome = push_test(db, access.producer_id, body.endpoint)
    if outcome == PUSH_GONE:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail=TEST_FAILED_DETAIL)
    if outcome != PUSH_SENT:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY, detail=TEST_FAILED_DETAIL
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/sign-out", response_model=PushStatusOut)
@limiter.limit(_WRITE_LIMIT)
def end_push_on_sign_out(
    request: Request,
    response: Response,
    body: PushSignOut,
    db: Session = Depends(get_db),
) -> Any:
    """She signed out on this browser: it hears no business's orders any more.
    `subscribed` = whether the account that signs out had turned it on, so the
    browser offers it back to her alone, never to the next person at the device.

    No sign-in on purpose. The session is ending in the same moment, and its
    access token has often expired by then. The endpoint is the proof: a
    secret address that only this browser and the server hold, and all it can
    do here is turn its own notification off."""
    row = (
        db.query(BusinessPushSubscription)
        .filter(BusinessPushSubscription.endpoint == body.endpoint)
        .one_or_none()
    )
    hers = row is not None and row.user_id == body.account_id
    if row is not None:
        db.delete(row)
        db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {"subscribed": hers}
