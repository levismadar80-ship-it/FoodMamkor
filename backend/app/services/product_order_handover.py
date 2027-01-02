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
History:  MEH-4012 (creation; review: the hour can come with a proposal,
          and the answer deadline, cancel cutoff and no-show read the agreed
          hour through `answer_by` / `agreed_start` / `agreed_end`).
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
from app.models.utc_datetime import as_utc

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
HANDOVER_CLOCK_DETAIL = api_error_detail(
    "order_handover_clock",
    "בגלל המעבר לשעון קיץ או חורף, השעה שבחרתם אינה אפשרית ביום הזה. בחרו שעה אחרת.",
)
HANDOVER_NIGHT_DETAIL = api_error_detail(
    "order_handover_night", "בהזמנה עם אלכוהול אי אפשר למסור בין 23:00 ל-07:00"
)


def _handover_refusal(detail: dict[str, object]) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail
    )


def answer_by(order: ProductOrder) -> datetime:
    """The latest moment a request can still be agreed (naive UTC). An hour
    order: its slot's start. A day order: the end of its day's span, since
    the hour is still open and may be late in the day. A parcel (MEH-4293):
    the end of its dispatch day, the same deadline its request lapses at."""
    whole_day = order.time_coordinated or order.fulfilment == "shipping"
    return order.slot_end if whole_day else order.slot_start  # type: ignore[return-value]


def change_answer_by(order: ProductOrder) -> datetime:
    """The latest moment the buyer can still accept a proposed change (naive
    UTC): the hour the proposal carries for a day order; for a parcel the end
    of the (proposed) dispatch day, as answer_by; else the proposed slot's
    start. MEH-4467: the parcel case used the span's start (08:00), so a
    change proposed on the dispatch day could no longer be accepted."""
    if order.time_coordinated and order.handover_start is not None:
        return order.handover_start  # type: ignore[return-value]
    if order.fulfilment == "shipping":
        return order.proposed_slot_end or order.slot_end  # type: ignore[return-value]
    return order.proposed_slot_start or order.slot_start  # type: ignore[return-value]


def hour_agreed(order: ProductOrder) -> bool:
    """A day order's proposal keeps its hour in the same two columns, and until
    the buyer accepts it nobody agreed to it (MEH-4821)."""
    return order.handover_start is not None and str(order.status) != "change_proposed"


def agreed_start(order: ProductOrder) -> datetime:
    """When the hand-over begins: the agreed hour, else the slot."""
    return order.handover_start if hour_agreed(order) else order.slot_start  # type: ignore[return-value]  # an untyped Column


def agreed_end(order: ProductOrder) -> datetime:
    """When the hand-over ends: the agreed hour, else the slot."""
    if not hour_agreed(order):
        return order.slot_end  # type: ignore[return-value]  # an untyped Column
    return order.handover_end or order.slot_end  # type: ignore[return-value]


def _is_real_wall_time(local: datetime) -> bool:
    """A spring-forward wall time can be constructed but will not roundtrip.

    Compare the wall-clock values, not fold: an autumn repeated hour is real
    on both folds, and the caller's existing fold choice stays unchanged.
    """
    roundtrip = local.astimezone(UTC).astimezone(ISRAEL_TZ)
    return roundtrip.replace(tzinfo=None) == local.replace(tzinfo=None)


def _refuse_bad_window(local_start: datetime, local_end: datetime) -> None:
    """End after start, on both clocks, at hours that exist, and not passed."""
    start_utc, end_utc = local_start.astimezone(UTC), local_end.astimezone(UTC)
    if local_end <= local_start:
        raise _handover_refusal(HANDOVER_ORDER_DETAIL)
    if not (_is_real_wall_time(local_start) and _is_real_wall_time(local_end)):
        raise _handover_refusal(HANDOVER_CLOCK_DETAIL)
    if end_utc <= start_utc:
        raise _handover_refusal(HANDOVER_ORDER_DETAIL)
    if start_utc <= utc_now():
        raise _handover_refusal(HANDOVER_PASSED_DETAIL)


def _agreed_hour_touches_night(local_start: datetime, local_end: datetime) -> bool:
    return local_start.time() < ALCOHOL_NIGHT_ENDS or (
        local_end.date() > local_start.date() or local_end.time() > ALCOHOL_NIGHT_STARTS
    )


def refuse_bad_hour(
    order: ProductOrder,
    local_start: datetime,
    local_end: datetime,
    shabbat_observant: bool,
) -> None:
    """What any hand-over hour must meet, agreed or moved later (MEH-4035)."""
    _refuse_bad_window(local_start, local_end)
    if shabbat_observant and is_rest_time(local_start, local_end):
        raise _handover_refusal(HANDOVER_REST_DETAIL)
    has_alcohol = any(line.contains_alcohol for line in order.items)
    if has_alcohol and _agreed_hour_touches_night(local_start, local_end):
        raise _handover_refusal(HANDOVER_NIGHT_DETAIL)


def handover_window(  # noqa: PLR0913 — the hour, its day, and the business's rule
    order: ProductOrder,
    starts: time | None,
    ends: time | None,
    shabbat_observant: bool,
    on_slot: datetime | None = None,
) -> tuple[datetime, datetime] | None:
    """Validate and calculate the agreed hour without changing the order.

    Use the order's own Israel day (or, for a
    proposal, on the day of the proposed slot `on_slot`). Required for a day
    order the business confirms or proposes a change to; ignored for an hour
    order, whose slot already is the hour."""
    if not order.time_coordinated:
        return None
    if starts is None:
        raise _handover_refusal(HANDOVER_NEEDED_DETAIL)
    slot = on_slot or order.slot_start
    day = as_utc(slot).astimezone(ISRAEL_TZ).date()  # type: ignore[arg-type]  # legacy Column annotation
    local_start = datetime.combine(day, starts, tzinfo=ISRAEL_TZ)
    local_end = (
        datetime.combine(day, ends, tzinfo=ISRAEL_TZ)
        if ends is not None
        else local_start + DEFAULT_HANDOVER
    )
    refuse_bad_hour(order, local_start, local_end, shabbat_observant)
    return local_start.astimezone(UTC), local_end.astimezone(UTC)


def set_handover(  # noqa: PLR0913 — same arguments as the shared calculation
    order: ProductOrder,
    starts: time | None,
    ends: time | None,
    shabbat_observant: bool,
    on_slot: datetime | None = None,
) -> None:
    """Store the same validated window shown in a read-only preview."""
    window = handover_window(order, starts, ends, shabbat_observant, on_slot)
    if window is None:
        return
    start_utc, end_utc = window
    order.handover_start = start_utc  # type: ignore[assignment]
    order.handover_end = end_utc  # type: ignore[assignment]
