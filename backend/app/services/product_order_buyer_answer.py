# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_buyer_answer
Purpose:  What the customer says happened with an order she sent through the
          site: she came although it is marked «לא הגיע», she received it or
          not, or she paid more than the order says.
Touches:  product_orders.buyer_answer / buyer_answer_at (written here;
          cleared by product_order_actions when a «לא הגיע» is undone and by
          product_order_privacy when the account is deleted).
Does NOT: move the order's status, charge or refund anything: an answer is a
          fact for the admin to read. Its one effect is that a contested
          «לא הגיע» does not count towards the phone block
          (services/product_order_create._check_phone_standing).
          Does NOT open by itself: `pricing.BUYER_REPORTS_OPEN`.
Related:  routers/product_order_buyer.py (POST /product-orders/status/report) ·
          services/product_order_views.py · services/product_order_outbox.py
          (no_show_email) · tests/test_meh3180_buyer_answer.py
History:  MEH-3180 (Sapir, 24/12/2026)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, cast

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, and_, or_
from sqlalchemy.orm import Session

from app import pricing
from app.api_errors import api_error_detail
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    ProductOrder,
    ProductOrderEvent,
)
from app.models.utc_datetime import as_utc
from app.services.product_order_actions import lock_order
from app.services.product_order_handover import agreed_end
from app.services.product_order_parcel import in_hand
from app.utils.clock import utc_now

# Said on an order marked «לא הגיע», each of these contests the mark.
CONTESTS_NO_SHOW = ("came", "received")
_AFTER_THE_TIME = ("received", "not_received", "paid_more")

ANSWER_CLOSED_DETAIL = api_error_detail(
    "order_answer_closed", "אי אפשר לענות על ההזמנה הזאת כרגע"
)


def answer_options(
    order: ProductOrder, closing: ProductOrderEvent | None, now: datetime
) -> tuple[str, ...]:
    """The answers this order takes now; () when it asks nothing. `closing` is
    the event that brought the order to its present status, or None."""
    if not pricing.BUYER_REPORTS_OPEN or order.source != "site":
        return ()
    state = str(order.status)
    if state == "no_show":
        return ("received", "came")
    if state == "handed":
        return _AFTER_THE_TIME if in_hand(order, now) else ()
    if state in PRODUCT_ORDER_ACCEPTED_STATUSES:
        # The business has not marked it, and its time has passed.
        return _AFTER_THE_TIME if now >= as_utc(agreed_end(order)) else ()
    if state == "cancelled" and order.confirmed_at is not None:
        by_business = closing is not None and closing.actor == "business"
        return ("received",) if by_business else ()
    return ()


def _closing_event(db: Session, order: ProductOrder) -> ProductOrderEvent | None:
    return (
        db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.to_status == order.status,
        )
        .order_by(ProductOrderEvent.created_at.desc())
        .first()
    )


def record_answer(db: Session, order_id: Any, answer: str) -> ProductOrder:
    """Keep her answer; a new one replaces it. The caller commits."""
    order = lock_order(db, order_id)
    now = utc_now()
    if answer not in answer_options(order, _closing_event(db, order), now):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=ANSWER_CLOSED_DETAIL
        )
    order.buyer_answer = answer  # type: ignore[assignment]
    order.buyer_answer_at = now  # type: ignore[assignment]
    return order


def standing_answer(order: ProductOrder) -> str | None:
    """Her answer, unless «לא הגיע» was marked after she gave it. That one
    answered another question, and the page told her the business would not see
    it: it must neither contest the mark nor stand in for a new answer."""
    if order.buyer_answer is None:
        return None
    if str(order.status) == "no_show" and order.closed_at is not None:
        said_at, marked_at = order.buyer_answer_at, order.closed_at
        if as_utc(cast(datetime, said_at)) < as_utc(cast(datetime, marked_at)):
            return None
    return str(order.buyer_answer)


def contests_no_show(order: ProductOrder) -> bool:
    return str(order.status) == "no_show" and (
        standing_answer(order) in CONTESTS_NO_SHOW
    )


def uncontested() -> ColumnElement[bool]:
    """The SQL side of `contests_no_show`, for the phone block's count."""
    return or_(
        # IS DISTINCT FROM: an order she never answered (NULL) stays in the count.
        and_(
            *(
                ProductOrder.buyer_answer.is_distinct_from(said)
                for said in CONTESTS_NO_SHOW
            )
        ),
        ProductOrder.buyer_answer_at < ProductOrder.closed_at,
    )
