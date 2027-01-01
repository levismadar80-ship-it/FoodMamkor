"""
Module:   product_order_paid
Purpose:  MEH-3962 — the business marks that the buyer paid it, or takes the
          mark back (a mis-tap on a phone), and the list's «לא שולם» filter.
Touches:  DB table product_orders, column paid_at only. No outbound message:
          the payment reminder is a WhatsApp link the business opens itself.
Does NOT: move money or record an amount — the buyer pays the business
          directly (ADR-042 §5). Does NOT change `status` or write the event
          log: paid is not a state of the order, and the state service
          (product_order_state.py) stays the only writer of `status`.
Related:  app/routers/product_order_business.py (POST /{id}/paid, ?payment=),
          frontend/components/dashboard/orders/OrderPaidControl.jsx
History:  MEH-3962 (creation, 27/11/2026; idea taken from KAMA; review round 1:
          handed orders owed only from OWED_HANDED_SINCE, one is_owed)
"""

from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import and_, or_
from sqlalchemy.orm import Query, Session

from app.api_errors import api_error_detail
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import (
    PRODUCT_ORDER_ACCEPTED_STATUSES,
    PRODUCT_ORDER_AGREED_STATUSES,
    ProductOrder,
)
from app.models.utc_datetime import as_utc
from app.schemas.payment_link import refund_timing
from app.utils.clock import utc_now

# An order the business has taken on. Before that (pending, a proposed change)
# nothing is owed yet; after a decline, cancellation or expiry nothing is owed.
# no_show may be marked (a buyer who paid ahead and did not come) but is not
# owed: nobody is going to pay for it.
PAYABLE_STATUSES = PRODUCT_ORDER_AGREED_STATUSES
OPEN_OWED_STATUSES = PRODUCT_ORDER_ACCEPTED_STATUSES
# DO NOT drop this cutoff — every order handed over before the mark existed has
# paid_at NULL, and without it a business would open the tab to «לא שולמו» on
# orders paid weeks ago (MEH-3962 review). 28/11/2026 00:00 Israel, aware UTC
# like handed_at.
OWED_HANDED_SINCE = datetime(2026, 11, 27, 22, 0, tzinfo=UTC)
NOT_PAYABLE_DETAIL = api_error_detail(  # MEH-1943
    "order_paid_mark_not_payable", "אפשר לסמן «שולם» רק בהזמנה שאישרתם"
)


def to_pay_agorot(order: ProductOrder) -> int:
    """What the buyer owes in all: the final price, else the estimate, plus
    delivery. The one sum for every email, file and AI tool; the site's twin is
    toPayAgorot (lib/product-orders.js), held to
    tests/fixtures/order_to_pay_cases.json."""
    goods = order.final_total_agorot
    if goods is None:
        goods = order.estimated_total_agorot
    return int(goods) + int(order.delivery_fee_agorot or 0)


def is_owed(order: ProductOrder) -> bool:
    """Taken on and not marked paid; a handed order only from the cutoff on.
    The one definition: the business view's `owed` and only_unpaid() agree."""
    if order.paid_at is not None:
        return False
    if order.status in OPEN_OWED_STATUSES:
        return True
    return bool(
        order.status == "handed"
        and order.handed_at is not None
        and as_utc(order.handed_at) >= as_utc(OWED_HANDED_SINCE)
    )


def set_order_paid(db: Session, order_id: Any, paid: bool) -> ProductOrder:
    """Mark the order paid (keeps the first time it was marked) or unpaid.

    Taking the mark back is always allowed, so a mis-tap can be undone on an
    order that has since closed.
    """
    order = (
        db.query(ProductOrder)
        .filter(ProductOrder.id == order_id)
        .with_for_update()
        .one()
    )
    if not paid:
        order.paid_at = None  # type: ignore[assignment]
        return order
    if order.status not in PAYABLE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NOT_PAYABLE_DETAIL
        )
    if order.paid_at is None:
        order.paid_at = utc_now()
    return order


def only_unpaid(query: "Query[ProductOrder]") -> "Query[ProductOrder]":
    """The orders a business is still owed for (is_owed, as SQL)."""
    return query.filter(
        ProductOrder.paid_at.is_(None),
        or_(
            ProductOrder.status.in_(OPEN_OWED_STATUSES),
            and_(
                ProductOrder.status == "handed",
                ProductOrder.handed_at >= OWED_HANDED_SINCE,
            ),
        ),
    )


def with_logged_payment(db: Session, orders: Iterable[ProductOrder]) -> set[Any]:
    """The orders among `orders` with a payment the business logged, of those
    whose buyer is told about money by it: cancelled (a refund) and taken on
    (due_at_pickup). One query for a whole list."""
    told = ("cancelled", *OPEN_OWED_STATUSES)
    ids = [o.id for o in orders if o.status in told]
    if not ids:
        return set()
    rows = db.query(ProductOrderPayment.order_id).filter(
        ProductOrderPayment.order_id.in_(ids)
    )
    return {order_id for (order_id,) in rows}


def due_at_pickup(order: ProductOrder, info: Any, logged: bool) -> int | None:
    """MEH-4467: what whoever collects the order pays at the counter, in
    agorot, for the message the buyer sends to a friend. None when we cannot
    say it for sure: marked paid, part of it logged, asked for ahead, or a
    price not final yet."""
    if order.status not in OPEN_OWED_STATUSES or not is_owed(order) or logged:
        return None
    if refund_timing(order.prepay_timing, info) is not None:  # type: ignore[arg-type]
        return None
    if order.final_total_agorot is None and (
        order.is_custom or any(line.price_is_estimate for line in order.items)
    ):
        return None
    goods = order.final_total_agorot
    if goods is None:
        goods = order.estimated_total_agorot
    return int(goods or 0) or None


# MEH-4467: an admin blocked the buyer and chose to cancel her open orders. The
# business reads it on the order, so it says who cancelled and not why.
CUSTOMER_BLOCKED_NOTE = "ההזמנה בוטלה על ידי צוות מהמקור"


def cancelled_by_us(order: ProductOrder) -> bool:
    """MEH-4467: cancelled with the block of the buyer's account. Only the
    system's own note counts: a business may type the same words."""
    return any(
        event.to_status == "cancelled"
        and event.actor == "system"
        and event.note == CUSTOMER_BLOCKED_NOTE
        for event in order.events
    )


def cancelled_after_paying(order: ProductOrder, info: Any, logged: bool) -> bool:
    """A cancelled order whose buyer may already have paid: the business had
    taken it on, and it marked or logged a payment, or it asked for the money
    ahead then or asks for it today, with a link or without (we never know who
    paid)."""
    if order.status != "cancelled" or order.confirmed_at is None:
        return False
    if order.paid_at is not None or logged:
        return True
    return refund_timing(order.prepay_timing, info) is not None
