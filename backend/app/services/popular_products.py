"""«הכי מוזמנים» on the business page (Refs MEH-4572).

The products of one business that its customers ordered most (site orders and
the ones the business added by hand), so
the page can offer them as a filter chip and mark the first of them (MEH-4863). Computed from the business's own
product orders; no buyer data leaves this module, only product ids.

A product counts once per order that held it (two of the same in one order is
one order). Only orders the business took count: an order still pending, or
declined, cancelled, expired or a no-show, says nothing about what sells.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.product_orders import (
    PRODUCT_ORDER_TAKEN_STATUSES,
    ProductOrder,
    ProductOrderItem,
)
from app.services.product_order_month import _utc_naive
from app.utils.clock import israel_now

POPULAR_LIMIT = 4
POPULAR_MIN_ORDERS = 2
POPULAR_WINDOW_DAYS = 60


def popular_product_ids(db: Session, producer_id: Any) -> list[str]:
    """Up to POPULAR_LIMIT product ids, most ordered first."""
    since = _utc_naive(israel_now() - timedelta(days=POPULAR_WINDOW_DAYS))
    orders = func.count(func.distinct(ProductOrderItem.order_id))
    rows = (
        db.query(ProductOrderItem.product_id, orders)
        .join(ProductOrder, ProductOrder.id == ProductOrderItem.order_id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(PRODUCT_ORDER_TAKEN_STATUSES),
            ProductOrder.slot_start >= since,
            ProductOrderItem.product_id.isnot(None),
        )
        .group_by(ProductOrderItem.product_id)
        .having(orders >= POPULAR_MIN_ORDERS)
        .order_by(orders.desc(), ProductOrderItem.product_id)
        .limit(POPULAR_LIMIT)
        .all()
    )
    return [str(product_id) for product_id, _ in rows]
