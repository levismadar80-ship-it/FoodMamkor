"""
Module:   product_order_handover
Purpose:  The hour a business agrees for a day order («יום שלם, השעה בתיאום»)
          when it confirms it: checked, then stored in
          product_orders.handover_start/end (naive UTC).
Touches:  product_orders.handover_start / handover_end (the caller commits).
Does NOT: move slot_start/slot_end — the per-day cap, daily stock and repeats
          match on them (product_order_menu._slot_load, order_places); does
          NOT confirm the order (product_order_actions.business_confirm).
Related:  app/services/product_order_slots.py (is_rest_time, the alcohol
          night), app/services/product_order_create.py (time_coordinated).
History:  MEH-4012 (creation).
"""

from datetime import UTC, datetime, time, timedelta

from fastapi import HTTPException, status

from app.api_errors import api_error_detail
from app.models.product_orders import ProductOrder
from app.services.product_order_slots import (
    ALCOHOL_NIGHT_ENDS,
    ALCOHOL_NIGHT_STARTS,
    is_rest_time,
)
from app.utils.clock import ISRAEL_TZ, utc_now

# With only a start given, the agreed hour reads as one hour long.
DEFAULT_HANDOVER = timedelta(hours=1)

HANDOVER_NEEDED_DETAIL = api_error_detail(
    "order_handover_needed",
    "בהזמנה הזאת נבחר יום בלבד. צריך לקבוע שעת מסירה לפני שמאשרים אותה",
)
HANDOVER_PASSED_DETAIL = api_error_detail(
    "order_handover_passed", "שעת המסירה כבר עברה. צריך לבחור שעה מאוחרת יותר"
)
HANDOVER_REST_DETAIL = api_error_detail(
    "order_handover_rest", "שעת המסירה נופלת בשבת או בחג"
)
HANDOVER_ORDER_DETAIL = api_error_detail(
    "order_handover_order", "שעת סיום המסירה צריכה להיות אחרי שעת ההתחלה"
)
HANDOVER_NIGHT_DETAIL = api_error_detail(
    "order_handover_night", "בהזמנה עם אלכוהול אי אפשר למסור בין 23:00 ל-07:00"
)


def _refuse(detail: dict[str, object]) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detail
    )


def set_handover(
    order: ProductOrder,
    starts: time | None,
    ends: time | None,
    shabbat_observant: bool,
) -> None:
    """Store the agreed hour on the order's own Israel day. Required for a day
    order the business confirms from «pending»; ignored for an hour order,
    whose slot already is the hour."""
    if not order.time_coordinated:
        return
    if starts is None:
        raise _refuse(HANDOVER_NEEDED_DETAIL)
    day = order.slot_start.replace(tzinfo=UTC).astimezone(ISRAEL_TZ).date()
    local_start = datetime.combine(day, starts, tzinfo=ISRAEL_TZ)
    local_end = (
        datetime.combine(day, ends, tzinfo=ISRAEL_TZ)
        if ends is not None
        else local_start + DEFAULT_HANDOVER
    )
    start_utc = local_start.astimezone(UTC).replace(tzinfo=None)
    end_utc = local_end.astimezone(UTC).replace(tzinfo=None)
    if local_end <= local_start:
        raise _refuse(HANDOVER_ORDER_DETAIL)
    if start_utc <= utc_now():
        raise _refuse(HANDOVER_PASSED_DETAIL)
    if shabbat_observant and is_rest_time(local_start, local_end):
        raise _refuse(HANDOVER_REST_DETAIL)
    has_alcohol = any(line.contains_alcohol for line in order.items)
    night = local_start.time() < ALCOHOL_NIGHT_ENDS or (
        local_end.date() > day or local_end.time() > ALCOHOL_NIGHT_STARTS
    )
    if has_alcohol and night:
        raise _refuse(HANDOVER_NIGHT_DETAIL)
    order.handover_start = start_utc  # type: ignore[assignment]
    order.handover_end = end_utc  # type: ignore[assignment]
