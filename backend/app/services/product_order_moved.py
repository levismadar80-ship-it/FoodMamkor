# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_moved
Purpose:  What a buyer's request to move a confirmed order says: whether one
          waits, the time it asks for, whether she may ask, and how each of
          its two readers sees it.
Touches:  Nothing but the order it is given (`forget`).
Does NOT: write a request or an answer: product_order_move_request does.
          Does NOT query: buyer_views calls `can_ask` for every order of a
          list, whose number of queries is fixed (MEH-4126).
Related:  app/services/product_order_state.py (calls `forget` on every move),
          app/services/product_order_views.py
History:  MEH-4467 (creation; Sapir 29/12/2026)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from app.models.product_orders import PRODUCT_ORDER_ACCEPTED_STATUSES, ProductOrder
from app.models.utc_datetime import as_utc
from app.services.product_order_handover import agreed_end, agreed_start
from app.utils.clock import ISRAEL_TZ

# «לבקש מועד או כתובת אחרים» on the order page, and the messages it needs. Off:
# new order messages wait for Sapir's word, and with them off nobody would hear
# of a request, so the page offers none and the two routes refuse. Turn on once
# Meta approved product_order_change_request_v1 and product_order_updated_v1.
MOVE_REQUESTS_LIVE = False
# The messages it sends: none goes out while it is off, one already waiting too.
MOVE_KINDS = ("change_asked", "change_answered", "answered_email")
# How the order history tells an accepted request from an edit of the products.
MOVED_NOTE = "לבקשת הלקוח:"
MAX_ASKS = 3


def forget_request(order: ProductOrder) -> None:
    """The order left «confirmed», so nobody will answer the request: to the
    buyer it was not accepted, and her page says that the order did not change."""
    if str(order.status) != "confirmed" and order.change_asked_at is not None:
        clear_request(order)
        order.change_accepted = False  # type: ignore[assignment]  # legacy Column annotation


def clear_request(order: ProductOrder) -> None:
    order.change_asked_at = None  # type: ignore[assignment]  # legacy Column annotation
    order.asked_slot_start = None  # type: ignore[assignment]  # legacy Column annotation
    order.asked_slot_end = None  # type: ignore[assignment]  # legacy Column annotation
    order.asked_address = None  # type: ignore[assignment]  # legacy Column annotation


def may_move_day(order: ProductOrder) -> bool:
    """A parcel's day is the business's own; a custom request was priced for
    its day, and is not made from the business's windows."""
    return str(order.fulfilment) != "shipping" and not order.is_custom


def may_move_address(order: ProductOrder) -> bool:
    return str(order.fulfilment) != "pickup"


def held_back(kind: str) -> bool:
    """A message about such a request while the switch is off."""
    return kind in MOVE_KINDS and not MOVE_REQUESTS_LIVE


def can_ask(order: ProductOrder, now: datetime) -> bool:
    return bool(
        MOVE_REQUESTS_LIVE
        and str(order.status) == "confirmed"
        and str(order.source) == "site"
        and order.change_asked_at is None
        and int(order.change_asks or 0) < MAX_ASKS
        and now < as_utc(agreed_start(order))
        and (may_move_day(order) or may_move_address(order))
    )


def _agreed_before_delay(order: ProductOrder) -> tuple[datetime, datetime]:
    """The hour as agreed: a delay belongs to the day it happened on."""
    start, end = as_utc(agreed_start(order)), as_utc(agreed_end(order))
    if order.late_from_start is None:
        return start, end
    first = as_utc(order.late_from_start)  # type: ignore[arg-type]  # legacy Column annotation
    return first, first + (end - start)


def window_on(
    order: ProductOrder, slot_start: datetime, slot_end: datetime
) -> tuple[datetime, datetime]:
    """When the order would be handed over on that slot. A day order keeps its
    agreed hour, on the new day."""
    start, end = as_utc(slot_start), as_utc(slot_end)
    if not order.time_coordinated or order.handover_start is None:
        return start, end
    was, until = _agreed_before_delay(order)
    day = start.astimezone(ISRAEL_TZ).date()
    kept = datetime.combine(day, was.astimezone(ISRAEL_TZ).time(), ISRAEL_TZ)
    moved = as_utc(kept)
    return moved, moved + (until - was)


def asked_window(order: ProductOrder) -> tuple[datetime, datetime] | None:
    """The time the request asks for; None when it names no day."""
    if order.asked_slot_start is None:
        return None
    return window_on(order, order.asked_slot_start, order.asked_slot_end)  # type: ignore[arg-type]  # legacy Column annotation


def _window_fields(order: ProductOrder) -> dict[str, datetime | None]:
    start, end = asked_window(order) or (None, None)
    return {"slot_start": start, "slot_end": end}


def for_buyer(order: ProductOrder) -> dict[str, Any] | None:
    if order.change_asked_at is not None:
        address = order.asked_address is not None
        return {"status": "waiting", **_window_fields(order), "address": address}
    if (
        order.change_accepted is None
        or str(order.status) not in PRODUCT_ORDER_ACCEPTED_STATUSES
    ):
        return None
    return {"status": "accepted" if order.change_accepted else "declined"}


def for_business(order: ProductOrder) -> dict[str, Any] | None:
    if order.change_asked_at is None:
        return None
    return {
        "asked_at": as_utc(order.change_asked_at),  # type: ignore[arg-type]  # legacy Column annotation
        **_window_fields(order),
        "address": order.asked_address,
    }
