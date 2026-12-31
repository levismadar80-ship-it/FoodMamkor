# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_slot_alerts
Purpose:  «לעדכן אותי אם יתפנה» routes (MEH-3216 follow-up, Sapir 15/12): a
          signed-in buyer asks for, or cancels, one email when a full order
          time of a business frees up; the order sheet reads which ones she
          waits for.
Touches:  DB table product_order_slot_alerts (through
          services/product_order_slot_alerts).
Does NOT: send the email: the 2-minute order tick does
          (services/product_order_slot_alerts.notify_freed).
Related:  app/services/product_order_slot_alerts.py,
          app/routers/product_restock.py (the same shape for a product)
History:  MEH-3216 follow-up (creation, 15/12/2026)
"""

from datetime import datetime
from typing import Any, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import get_current_user, require_verified_email
from app.database import get_db
from app.models.models import Producer, User
from app.models.product_order_slot_alerts import ProductOrderSlotAlert
from app.models.utc_datetime import as_utc
from app.rate_limit import limiter
from app.services.product_order_guards import require_product_orders_enabled
from app.schemas.product_order_offer import Fulfilment
from app.schemas.product_order_slot_alerts import MySlotAlertsOut, SlotAlertIn
from app.services import product_order_slot_alerts as alerts
from app.utils.clock import utc_now

router = APIRouter(
    tags=["product-orders"], dependencies=[Depends(require_product_orders_enabled)]
)

# MEH-1943: coded errors; the same words are error.api.<code> in he.json.
NOT_FOUND_DETAIL = api_error_detail(
    "slot_alert_not_on_menu", "המועד הזה כבר לא פתוח להזמנות. אפשר לבחור מועד אחר."
)
OPEN_DETAIL = api_error_detail(
    "slot_alert_slot_open", "המועד התפנה, ואפשר לבחור אותו עכשיו."
)
CAP_DETAIL = api_error_detail(
    "slot_alert_cap",
    "אפשר לבקש עדכון על עד {max} מועדים בבת אחת. כדי להוסיף עוד, אפשר לבטל עדכון על מועד אחר.",
    max=alerts.MAX_OPEN_SLOT_ALERTS,
)


def _alert_utc(value: datetime) -> datetime:
    # MEH-4443 C3: Slot.start is aware UTC; a naive body value is taken as UTC.
    return as_utc(value)


def _alert_key(body: SlotAlertIn) -> alerts.SlotKey:
    return (
        _alert_utc(body.start),
        body.fulfilment,
        str(body.location_id or ""),
        body.zone_name or "",
    )


def _my_alert(db: Session, user: User, producer_id: UUID, key: alerts.SlotKey) -> Any:
    start, fulfilment, location_key, zone_name = key
    return db.query(ProductOrderSlotAlert).filter(
        ProductOrderSlotAlert.user_id == user.id,
        ProductOrderSlotAlert.producer_id == producer_id,
        ProductOrderSlotAlert.slot_start == start,
        ProductOrderSlotAlert.fulfilment == fulfilment,
        ProductOrderSlotAlert.location_key == location_key,
        ProductOrderSlotAlert.zone_name == zone_name,
    )


@router.get("/producers/{producer_id}/slot-alerts/mine", response_model=MySlotAlertsOut)
@limiter.limit("120/minute")
def get_my_slot_alerts(
    request: Request,
    producer_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    """The full times of this business the caller waits for. Own rows only."""
    rows = alerts.my_alerts_for_producer(db, user.id, producer_id)
    return {
        "alerts": [
            {
                "start": as_utc(cast(datetime, row.slot_start)),
                "fulfilment": row.fulfilment,
                "location_id": row.location_key or None,
                "zone_name": row.zone_name or None,
            }
            for row in rows
        ]
    }


@router.put(
    "/producers/{producer_id}/slot-alert",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
@limiter.limit("30/hour")
def put_slot_alert(
    request: Request,
    producer_id: UUID,
    body: SlotAlertIn,
    # Verified only: the site emails this address (as product_restock).
    user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> Response:
    """Ask for one email when this full time has room again. Idempotent.
    404 when the business takes no orders or the time is not on its menu,
    409 when the time is open (order it now) or at the caller's cap."""
    key = _alert_key(body)
    if _my_alert(db, user, producer_id, key).first() is not None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    producer = db.get(Producer, producer_id)
    state = alerts.menu_state(db, producer, utc_now())
    if state is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL)
    open_slots, full_slots = state
    if key in {alerts.slot_key(s) for s in open_slots}:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=OPEN_DETAIL)
    full = next((s for s in full_slots if alerts.slot_key(s) == key), None)
    if full is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL)
    if alerts.open_alert_count(db, user.id) >= alerts.MAX_OPEN_SLOT_ALERTS:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=CAP_DETAIL)
    db.add(
        ProductOrderSlotAlert(
            user_id=user.id,
            producer_id=producer_id,
            slot_start=key[0],
            slot_end=full.end,
            fulfilment=key[1],
            location_key=key[2],
            zone_name=key[3],
        )
    )
    try:
        db.commit()
    except IntegrityError:  # a double tap raced the first insert: one row stays
        db.rollback()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/producers/{producer_id}/slot-alert",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
@limiter.limit("30/hour")
def delete_slot_alert(  # noqa: PLR0913 — the slot is four query fields
    request: Request,
    producer_id: UUID,
    start: datetime,
    fulfilment: Fulfilment,
    location_id: UUID | None = None,
    zone_name: str | None = Query(default=None, max_length=40),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Cancel. Only the caller's own request; none left is still 204."""
    body = SlotAlertIn(
        start=start, fulfilment=fulfilment, location_id=location_id, zone_name=zone_name
    )
    _my_alert(db, user, producer_id, _alert_key(body)).delete(synchronize_session=False)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
