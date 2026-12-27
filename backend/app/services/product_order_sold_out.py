"""
Module:   product_order_sold_out
Purpose:  «נגמר» for a day (MEH-4296): a product ran out, so it comes off
          every open order of that Israel day at once, and the total goes
          down by what it cost. An order that held nothing else is closed with
          the ordinary message: declined while it waits, cancelled once it was
          confirmed. The product is then marked «אזל כרגע» so no one orders it.
Touches:  product_orders / product_order_items (rows locked), products.in_stock;
          the closing moves go through product_order_state, which owes the
          buyer's message (product_order_outbox). An order that only lost a
          line keeps what came off in product_orders.removed_items, which the
          buyer's page shows; once it was confirmed, a buyer with an account is
          owed an email too (product_order_items_removed_email).
Does NOT: send that news by WhatsApp: there is no approved template for it
          (Sapir 16/12, no Meta template); the owner's screen offers a ready
          WhatsApp text instead, which is all a guest gets. Does NOT
          touch, and counts as skipped for her to handle on the order's own
          card: an order waiting for the buyer's answer to a proposed change
          (its proposed total was priced with the line), a weighed line whose
          final price was already set (what that line cost is not known), and
          an order with a payment already marked or logged (what is owed back
          is hers to settle). Does NOT recompute the delivery fee or check the
          minimum order: a lower subtotal never raises the fee, and the
          minimum guards the buyer's cart, not the business's own change.
          Does NOT substitute a product or refund. Does NOT commit: the route
          does.
Related:  app/services/product_options.py mark_order_sold_out (the per-order
          «אזל» on a decline), app/services/product_daily_stock.py (the days)
History:  MEH-4296 (creation, 16/12/2026); MEH-4467 (the buyer is told, 27/12)
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.models import Product
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProductOrder,
    ProductOrderItem,
)
from app.services.order_scope import ALL_ORDERS, OrderScope
from app.services import product_order_actions as actions
from app.services import product_order_items_removed_email as removed_email
from app.services.product_daily_stock import _utc_bounds, israel_day
from app.services.product_order_state import Actor

# The statuses a line may come off: «נגמר» is said before the order is ready
# to hand over or while it is being made, never after it was handed.
EDITABLE_STATUSES = ("pending", "confirmed", "ready")


def closing_note(name: str) -> str:
    """The note on an order that held only this product; the buyer reads it."""
    return f"אזל המלאי של {name}"


@dataclass
class SoldOutResult:
    changed: list[ProductOrder] = field(default_factory=list)
    closed: list[ProductOrder] = field(default_factory=list)
    skipped: int = 0
    emailed: int = 0  # of `changed`: buyers the site emails about it


def _orders_with(
    db: Session, producer_id: Any, product_id: Any, day: date, scope: OrderScope
) -> list[Any]:
    """Ids of this business's open orders on `day` that hold the product."""
    lo, hi = _utc_bounds(day, day)
    rows = scope.narrow(
        db.query(ProductOrder.id, ProductOrder.slot_start)
        .join(ProductOrderItem, ProductOrderItem.order_id == ProductOrder.id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
            ProductOrder.slot_start >= lo,
            ProductOrder.slot_start < hi,
            ProductOrderItem.product_id == product_id,
        )
        .distinct()
        # Locks are taken in id order, as every other locker of many orders.
        .order_by(ProductOrder.id)
    ).all()
    return [oid for oid, start in rows if israel_day(start) == day]


def _take_off(order: ProductOrder, lines: list[ProductOrderItem]) -> None:
    removed = sum(int(ln.unit_price_agorot) * int(ln.qty) for ln in lines)
    # A new list: a change inside the old one is not saved (plain JSONB).
    came_off = [
        {
            "name": ln.name,
            "variant_name": ln.variant_name,
            "qty": ln.qty,
            "price_unit": ln.price_unit,
        }
        for ln in lines
    ]
    kept: Any = [*(order.removed_items or []), *came_off]
    order.removed_items = kept
    for line in lines:
        order.items.remove(line)  # delete-orphan: the row goes with it
    estimated: Any = order.estimated_total_agorot
    lowered: Any = max(0, int(estimated) - removed)
    order.estimated_total_agorot = lowered
    final: Any = order.final_total_agorot
    if final is not None:
        lowered_final: Any = max(0, int(final) - removed)
        order.final_total_agorot = lowered_final


def _paid_any(db: Session, order: ProductOrder) -> bool:
    if order.paid_at is not None:
        return True
    logged = db.query(ProductOrderPayment.id).filter_by(order_id=order.id).first()
    return logged is not None


def _sold_out_one(
    db: Session, order_id: Any, product_id: Any, name: str, actor: Actor
) -> str:
    """'changed', 'closed', 'skipped' (hers to handle on the card) or 'gone'
    (no longer open, or no longer holding it) for one order, under its lock."""
    order = actions.lock_order(db, order_id)
    lines = [ln for ln in order.items if ln.product_id == product_id]
    if str(order.status) not in PRODUCT_ORDER_OPEN_STATUSES or not lines:
        return "gone"  # it moved between the read and the lock
    if str(order.status) not in EDITABLE_STATUSES or _paid_any(db, order):
        return "skipped"
    if len(lines) == len(order.items):
        # Nothing is left to price, so a final price set before does not matter.
        to = "declined" if str(order.status) == "pending" else "cancelled"
        actions.business_simple_move(db, order.id, actor, to, closing_note(name))
        return "closed"
    if order.final_total_agorot is not None and any(
        ln.price_is_estimate for ln in lines
    ):
        return "skipped"
    _take_off(order, lines)
    return "changed"


def sold_out_for_day(  # noqa: PLR0913 — one argument per fact the move needs
    db: Session,
    producer_id: Any,
    product_id: Any,
    day: date,
    actor: Actor,
    mark_product: bool,
    scope: OrderScope = ALL_ORDERS,
) -> SoldOutResult:
    """Take the product off every open order of `day`. Each order runs in its
    own savepoint, so a refusal leaves only that order as it was."""
    # The same order of locks as order creation: the business, then the
    # product, then the orders.
    actions.lock_business(db, producer_id)
    product = (
        db.query(Product)
        .filter(Product.id == product_id, Product.producer_id == producer_id)
        .with_for_update(of=Product)
        .first()
    )
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            # The same words as the surprise-bag form's missing product.
            detail=api_error_detail("rescue_item_product_not_found", "המוצר לא נמצא"),
        )
    name = str(product.name)
    out = SoldOutResult()
    for order_id in _orders_with(db, producer_id, product_id, day, scope):
        try:
            with db.begin_nested():
                verdict = _sold_out_one(db, order_id, product_id, name, actor)
        except HTTPException:
            verdict = "skipped"
        if verdict == "skipped":
            out.skipped += 1
        if verdict in ("skipped", "gone"):
            continue
        order = db.get(ProductOrder, order_id)
        if order is None:  # it was just locked in this session
            continue
        (out.changed if verdict == "changed" else out.closed).append(order)
        if verdict == "changed" and removed_email.owe_items_removed(db, order):
            out.emailed += 1
    # The menu is the owner's: a staff member's «נגמר» clears the orders but
    # leaves the switch, the same as a staff decline (MEH-4572 chunk E).
    if mark_product:
        product.in_stock = False  # type: ignore[assignment]
    return out
