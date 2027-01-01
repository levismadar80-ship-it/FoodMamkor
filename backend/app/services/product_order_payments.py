"""
Module:   product_order_payments
Purpose:  MEH-3962 — the business logs a payment it got on an order (a
          deposit, the balance) or deletes a mis-typed one, and the order's
          «שולם» mark follows the sum: paid in full sets paid_at, a delete
          that leaves less than the price clears it.
Touches:  DB tables product_order_payments and product_orders (paid_at only).
          No outbound message.
Does NOT: move money (ADR-042 §5). Does NOT change `status` (the state
          service is its only writer). Does NOT decide who may reach the
          order: the router does, with visible_orders.
Related:  services/product_order_paid.py (PAYABLE_STATUSES, the manual mark),
          services/product_order_outbox.py:413 (_to_pay, the same price),
          routers/product_order_payments.py
History:  MEH-3962 (creation, 09/12/2026)
          MEH-4467 (27/12/2026: the same form sent twice is one payment)
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable
from datetime import date
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.product_order_payments import (
    MAX_PAYMENTS_PER_ORDER,
    ProductOrderPayment,
)
from app.models.product_orders import ProductOrder
from app.services.product_order_actions import NOT_FOUND_DETAIL
from app.services.product_order_paid import NOT_PAYABLE_DETAIL, PAYABLE_STATUSES
from app.utils.clock import israel_today, utc_now

TOO_MANY_DETAIL = api_error_detail(
    "order_payments_too_many",
    "אפשר לרשום עד {max} תשלומים בהזמנה אחת",
    max=MAX_PAYMENTS_PER_ORDER,
)
FUTURE_DAY_DETAIL = api_error_detail(
    "order_payment_future_day", "תאריך התשלום לא יכול להיות אחרי היום"
)


def to_pay_agorot(order: ProductOrder) -> int:
    """What the buyer owes in all: the final price, else the estimate, plus
    delivery. REUSES: services/product_order_outbox.py:413 (_to_pay)."""
    goods = order.final_total_agorot
    if goods is None:
        goods = order.estimated_total_agorot
    return int(goods) + int(order.delivery_fee_agorot or 0)


def left_agorot(order: ProductOrder, paid: int) -> int:
    """What is left to pay once `paid` was logged, never below zero (the
    dashboard's leftAgorot in frontend/lib/order-payments.js)."""
    return max(0, to_pay_agorot(order) - paid)


def _paid_sum(db: Session, order_id: Any) -> int:
    total = (
        db.query(func.coalesce(func.sum(ProductOrderPayment.amount_agorot), 0))
        .filter(ProductOrderPayment.order_id == order_id)
        .scalar()
    )
    return int(total or 0)


def _locked_order(db: Session, order_id: Any) -> ProductOrder:
    # The order row is the lock: two payments at once are counted one after
    # the other, so the cap and the paid mark see each other.
    return (
        db.query(ProductOrder)
        .filter(ProductOrder.id == order_id)
        .with_for_update()
        .one()
    )


def add_payment(  # noqa: PLR0913 — one payment's fields
    db: Session,
    order_id: Any,
    amount_agorot: int,
    method: str,
    paid_on: date | None,
    user_id: Any,
    idempotency_key: uuid.UUID | None = None,
) -> ProductOrder:
    """Log one payment. Paid in full (or more) marks the order paid.

    The same form sent again (its first answer got lost) has the same key, so it
    gives the same row id: the order comes back as it is, with one payment. The
    order row is locked first, so two sends at once are read one by one."""
    order = _locked_order(db, order_id)
    row_id = uuid.uuid4()
    if idempotency_key is not None:
        row_id = uuid.uuid5(order.id, str(idempotency_key))  # type: ignore[arg-type]  # a loaded row: order.id is a UUID here
        if db.get(ProductOrderPayment, row_id) is not None:
            return order
    if order.status not in PAYABLE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=NOT_PAYABLE_DETAIL
        )
    today = israel_today()
    day = paid_on or today
    if day > today:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=FUTURE_DAY_DETAIL
        )
    held = (
        db.query(ProductOrderPayment)
        .filter(ProductOrderPayment.order_id == order.id)
        .count()
    )
    if held >= MAX_PAYMENTS_PER_ORDER:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=TOO_MANY_DETAIL
        )
    db.add(
        ProductOrderPayment(
            id=row_id,
            order_id=order.id,
            amount_agorot=amount_agorot,
            method=method,
            paid_on=day,
            created_by=user_id,
        )
    )
    db.flush()
    if order.paid_at is None and _paid_sum(db, order.id) >= to_pay_agorot(order):
        order.paid_at = utc_now()
    return order


def delete_payment(db: Session, order_id: Any, payment_id: Any) -> ProductOrder:
    """Delete a mis-typed payment. If what is left no longer covers the price,
    the «שולם» mark goes too; the business can mark it again by hand."""
    order = _locked_order(db, order_id)
    row = (
        db.query(ProductOrderPayment)
        .filter(
            ProductOrderPayment.id == payment_id,
            ProductOrderPayment.order_id == order.id,
        )
        .first()
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )
    db.delete(row)
    db.flush()
    if order.paid_at is not None and _paid_sum(db, order.id) < to_pay_agorot(order):
        order.paid_at = None  # type: ignore[assignment]
    return order


def settle_after_edit(db: Session, order: ProductOrder, owed_before: int) -> None:
    """The «שולם» mark after the business changed what the order holds
    (services/product_order_edit.py): logged payments are summed again; a mark
    already there covered the old price, so it holds until the price goes up."""
    owed = to_pay_agorot(order)
    logged = _paid_sum(db, order.id)
    marked = order.paid_at is not None and owed <= owed_before
    covered = marked or (logged > 0 and logged >= owed)
    if not covered:
        order.paid_at = None  # type: ignore[assignment]
    elif order.paid_at is None:
        order.paid_at = utc_now()


def paid_by_order(db: Session, order_ids: Iterable[Any]) -> dict[str, int]:
    """The logged sum of each of these orders that has a payment, in one query."""
    return {
        order_id: sum(p["amount_agorot"] for p in logged)
        for order_id, logged in payments_by_order(db, order_ids).items()
    }


def payments_by_order(
    db: Session, order_ids: Iterable[Any]
) -> dict[str, list[dict[str, Any]]]:
    """Every payment of these orders, oldest first, in one query."""
    wanted = list({str(i) for i in order_ids})
    out: dict[str, list[dict[str, Any]]] = defaultdict(list)
    if not wanted:
        return out
    rows = (
        db.query(ProductOrderPayment)
        .filter(ProductOrderPayment.order_id.in_(wanted))
        .order_by(ProductOrderPayment.paid_on, ProductOrderPayment.created_at)
        .all()
    )
    for row in rows:
        out[str(row.order_id)].append(
            {
                "id": str(row.id),
                "amount_agorot": int(row.amount_agorot),
                "method": str(row.method),
                "paid_on": row.paid_on,
            }
        )
    return out
