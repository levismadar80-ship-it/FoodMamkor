# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_closed
Purpose:  How a closed order ended (declined, cancelled and by whom, expired),
          so the message about it says what is true.
Touches:  reads product_order_events.
Does NOT: word or send the message (product_order_copy, product_order_outbox).
Related:  app/services/product_order_outbox.py (the only caller).
History:  MEH-4467 (moved out of product_order_outbox when the buyer's own
          cancel joined, 1/1/2027).
"""

from sqlalchemy.orm import Session

from app.models.product_orders import ProductOrder, ProductOrderEvent


def closed_variant(db: Session, order: ProductOrder) -> str:
    """Which «closed» wording is true: the business declined or cancelled, the
    buyer cancelled, the business did not answer in time, or none of these (see
    CLOSED_EMAIL["neutral"])."""
    status = str(order.status)
    event = (
        db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.to_status == status,
        )
        .order_by(ProductOrderEvent.created_at.desc())
        .first()
    )
    if event is None:
        return "neutral"
    if status == "expired" and event.from_status == "change_proposed":
        # the buyer was the one asked to answer
        return "price_unanswered" if order.is_custom else "change_unanswered"
    if status == "cancelled" and event.actor == "customer":
        return "by_buyer"
    if status == "cancelled" and event.actor not in ("business", "admin"):
        return "neutral"  # e.g. the business was taken off the site
    return status


def can_order_again(order: ProductOrder) -> bool:
    """Whether the order page shows «להזמין שוב» on a closed order: one of its
    products still exists (`canOrderAgain`, frontend/lib/order-again.js)."""
    return any(
        line.product_id is not None
        and (not line.variant_name or line.variant_id is not None)
        for line in order.items
    )
