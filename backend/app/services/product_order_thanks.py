# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_thanks
Purpose:  The customer's private thank-you for an order she received: one tap
          on her order page, one email to the business, one line on its card.
Touches:  product_orders.thanked_at (written here; cleared by
          product_order_privacy when the account is deleted);
          product_order_notifications (one buyer_thanks email).
Does NOT: publish anything or count as a review (that is the verified-review
          link), take a text, or change the order's status.
Related:  routers/product_order_buyer.py (POST /product-orders/status/thank) ·
          services/product_order_copy.py (ORDER_NEWS) ·
          tests/test_meh4867_order_thanks.py
History:  MEH-4867 (Sapir, 26/12/2026)
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.product_orders import ProductOrder
from app.services.product_order_actions import lock_order
from app.services.product_order_parcel import in_hand
from app.utils.clock import utc_now

THANKS_CLOSED_DETAIL = api_error_detail(
    "order_thanks_closed", "אי אפשר לשלוח תודה על ההזמנה הזאת כרגע"
)


def can_thank(order: ProductOrder) -> bool:
    """In her hands (a parcel: not on the day it left), sent through the site, and not thanked yet. An order the
    business wrote in itself (source "owner") gets no messages (MEH-4200)."""
    return in_hand(order) and str(order.source) == "site" and order.thanked_at is None


def send_thanks(db: Session, order_id: Any) -> ProductOrder:
    """Keep the thank-you and owe the business one email. A second tap changes
    nothing and is not an error. The caller commits."""
    from app.services.product_order_outbox import owe_buyer_thanks  # cycle

    order = lock_order(db, order_id)
    if order.thanked_at is not None:
        return order
    if not can_thank(order):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=THANKS_CLOSED_DETAIL
        )
    now = utc_now()
    order.thanked_at = now
    owe_buyer_thanks(db, order, now)
    return order
