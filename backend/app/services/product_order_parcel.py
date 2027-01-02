# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_parcel
Purpose:  A parcel after the business sent it: «handed» is the day it left, not
          the day it arrived. Its tracking number, when it is taken to be in the
          buyer's hands, and when to ask her how it was.
Touches:  product_orders.tracking_number (the only writer).
Does NOT: talk to a carrier: nobody tells the site that a parcel arrived, so the
          days on the way are the business's own setting. Does NOT message
          anyone (product_order_outbox does) or commit.
Related:  app/services/product_order_shipping.py (the offer, the days, the fee),
          app/routers/product_order_edit.py (PUT …/tracking)
History:  MEH-4467 (creation; Sapir 29/12/2026)
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, cast

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.market import MARKET
from app.models.product_orders import ProducerOrderSettings, ProductOrder
from app.models.utc_datetime import as_utc
from app.services import product_order_actions as actions
from app.services.product_order_shipping import SHIPPING
from app.utils.clock import ISRAEL_TZ, utc_now

# What an app reads instead of «נמסרה» for a parcel that left: the buyer's
# screen and the business's each have their own words (parcel_left, he.json).
PARCEL_LEFT_TEXT = "יצאה לדרך"
PARCEL_LEFT_TEXT_OWNER = "החבילה נשלחה"
# Asked «איך היה?» a day after the order reached the buyer (MEH-3624).
REVIEW_REQUEST_AFTER = timedelta(hours=24)
# Business days on the way, for a business that did not say.
DEFAULT_TRANSIT_DAYS = 5
# No parcel is in the buyer's hands within a day of leaving the business.
_ON_ITS_WAY_AT_LEAST = timedelta(hours=24)
# The market's weekend, as datetime.weekday().
_REST_DAYS = tuple((day - 1) % 7 for day in MARKET.weekend_days)

NOT_SENT_DETAIL = api_error_detail(
    "order_tracking_not_sent",
    'אפשר להוסיף מספר מעקב רק להזמנה במשלוח לכל הארץ, אחרי שסימנתם "החבילה נשלחה"',
)


def is_parcel(order: ProductOrder) -> bool:
    return str(order.fulfilment) == SHIPPING


def in_hand(order: ProductOrder, now: datetime | None = None) -> bool:
    """The buyer has what she ordered: handed over, and for a parcel not on the
    day it left. Until then nobody asks her how it was or whether it came."""
    if str(order.status) != "handed":
        return False
    if not is_parcel(order) or order.handed_at is None:
        return True
    left = as_utc(cast(datetime, order.handed_at))
    return as_utc(now or utc_now()) >= left + _ON_ITS_WAY_AT_LEAST


def _business_days_later(start: datetime, days: int) -> datetime:
    at = start.astimezone(ISRAEL_TZ)
    while days > 0:
        at += timedelta(days=1)
        if at.weekday() not in _REST_DAYS:
            days -= 1
    return as_utc(at)


def ask_how_it_was_at(db: Session, order: ProductOrder, now: datetime) -> datetime:
    """A day after the hand-over; a parcel, a day after it should have arrived."""
    if not is_parcel(order):
        return now + REVIEW_REQUEST_AFTER
    days = (
        db.query(ProducerOrderSettings.shipping_transit_days)
        .filter(ProducerOrderSettings.producer_id == order.producer_id)
        .scalar()
    )
    arrived = _business_days_later(now, int(days or DEFAULT_TRANSIT_DAYS))
    return arrived + REVIEW_REQUEST_AFTER


def keep_tracking(order: ProductOrder, number: str | None) -> None:
    """The number of a parcel that is leaving or has left; None takes it off."""
    if not is_parcel(order):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NOT_SENT_DETAIL
        )
    order.tracking_number = number  # type: ignore[assignment]  # legacy Column annotation


def set_tracking(db: Session, order_id: Any, number: str | None) -> ProductOrder:
    """Add, correct or take off the number of a parcel that already left."""
    order = actions.lock_order(db, order_id)
    if str(order.status) != "handed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NOT_SENT_DETAIL
        )
    keep_tracking(order, number)
    order.updated_at = utc_now()  # type: ignore[assignment]  # legacy Column annotation
    db.flush()
    return order
