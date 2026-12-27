# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_month_report
Purpose:  MEH-3962 — «סיכום החודש»: one Israel month of a business's orders
          summed (how many, what they come to, the cost, what is left) and
          the payments it recorded that month, one row each, for the file
          the owner sends her accountant.
Touches:  reads product_orders, product_order_items, product_order_payments.
          Writes nothing.
Does NOT: issue a receipt or an invoice (in Israel that is an approved
          system's job; the file says so). Does NOT decide who may read it:
          the router lets the owner in, never order staff (the cost is hers).
Related:  services/product_order_margin.py (order_margin, one order's figure),
          services/billing_summary.py:55 (Month, the Israel month),
          services/product_order_month.py (a different count: handed site
          orders for the «דרך האתר» line),
          services/product_order_payments.py:47 (to_pay_agorot, the price)
History:  MEH-3962 (creation, 09/12/2026) · MEH-4572 (top_products, 10/12/2026) ·
          MEH-4575 (channels, 10/12/2026) · MEH-3180 (cancellations, 24/12/2026)
"""

from datetime import date, datetime
from typing import Any, TypedDict
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from app import pricing
from app.api_errors import api_error_detail
from app.models.models import GroupBuy, GroupBuyCommit, ProducerLocation
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import (
    PRODUCT_ORDER_CHANNELS,
    ProductOrder,
    ProductOrderEvent,
)
from app.models.rescue import RescueOffer, RescueOrder
from app.services import product_multi_buy  # «3 ב-100»: the one line sum
from app.services.billing_summary import Month
from app.services.product_order_margin import order_margin

# REUSES: services/product_order_month.py:32 — an Israel month edge as the
# naive UTC the order columns store.
from app.services.product_order_month import _utc_naive
from app.services.product_order_payments import to_pay_agorot
from app.utils.clock import ISRAEL_TZ
from app.models.utc_datetime import as_utc

# Not on the calendar at all (A's rule), and a no-show is not a sale.
NOT_COUNTED = ("declined", "cancelled", "expired", "no_show")
# One month of a small business; a cap keeps one response bounded.
MAX_ORDERS = 5000
MAX_PAYMENTS = 5000
# «מה נמכר הכי הרבה»: a short list, read at a glance.
TOP_PRODUCTS = 5
TOO_MANY_DETAIL = api_error_detail(
    "orders_month_too_many",
    "בחודש הזה יש יותר הזמנות ממה שאפשר לסכם כאן. כתבו לנו ונעזור.",
)


class PaymentRow(TypedDict):
    paid_on: date
    customer_name: str
    order_day: date
    method: str
    amount_agorot: int


class TopProduct(TypedDict):
    name: str
    variant_name: str | None
    qty: int
    total_agorot: int


def _top_products(orders: list[Any]) -> list[TopProduct]:
    """The month's lines grouped by product and option, largest sum first.
    A line with no product (a free line, MEH-4518) groups by its name. The
    sum, not the count, ranks: a kilo and a unit do not add up, shekels do."""
    rows: dict[tuple[Any, ...], TopProduct] = {}
    for order in orders:
        for line in order.items:
            key = (line.product_id or line.name, line.variant_name)
            row = rows.setdefault(
                key,
                {
                    "name": line.name,
                    "variant_name": line.variant_name,
                    "qty": 0,
                    "total_agorot": 0,
                },
            )
            row["qty"] += int(line.qty)
            row["total_agorot"] += product_multi_buy.line_total_agorot(line)
    ranked = sorted(
        rows.values(), key=lambda r: (-r["total_agorot"], -r["qty"], r["name"])
    )
    return ranked[:TOP_PRODUCTS]


def _channels(orders: list[Any]) -> dict[str, int]:
    """MEH-4575: the month's site orders by where they came from. «other»
    is a site order whose way in is not known (no `?src=`, an AI app, an
    order from before the column). The business's own orders are not here:
    the site did not bring them."""
    counts = dict.fromkeys((*PRODUCT_ORDER_CHANNELS, "other"), 0)
    for order in orders:
        if order.source != "site":
            continue
        counts[order.channel or "other"] += 1
    return counts


def _israel_day(when: datetime) -> date:
    return as_utc(when).astimezone(ISRAEL_TZ).date()


def _orders(db: Session, producer_id: UUID, month: Month) -> list[Any]:
    return (
        db.query(ProductOrder)
        .options(selectinload(ProductOrder.items))
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.slot_start >= _utc_naive(month.start()),
            ProductOrder.slot_start < _utc_naive(month.next().start()),
            ProductOrder.status.notin_(NOT_COUNTED),
        )
        .order_by(ProductOrder.slot_start)
        .limit(MAX_ORDERS + 1)
        .all()
    )


def _cancellations(db: Session, producer_id: UUID, month: Month) -> tuple[int, int]:
    """(site orders the business accepted, those it then cancelled itself).
    An order belongs to the month it was due to be handed over in, as on the
    rest of this card, whenever it was accepted. One the buyer, or a deleted
    account, cancelled is not the business's."""
    by_business = (
        db.query(ProductOrderEvent.id)
        .filter(
            ProductOrderEvent.order_id == ProductOrder.id,
            ProductOrderEvent.to_status == "cancelled",
            ProductOrderEvent.actor == "business",
        )
        .exists()
    )
    # One SELECT, so an order cancelled meanwhile can't show as «2 of 1».
    accepted, cancelled = (
        db.query(
            func.count(ProductOrder.id),
            func.count(ProductOrder.id).filter(
                ProductOrder.status == "cancelled", by_business
            ),
        )
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.slot_start >= _utc_naive(month.start()),
            ProductOrder.slot_start < _utc_naive(month.next().start()),
            ProductOrder.source == "site",
            ProductOrder.confirmed_at.isnot(None),
        )
        .one()
    )
    return accepted, cancelled


def _has_reservations(db: Session, producer_id: UUID) -> bool:
    """Did anyone ever join a group buy of the business or reserve its bag? A
    business that sells only those has its orders file too."""
    joined = (
        db.query(GroupBuyCommit.id)
        .join(GroupBuy, GroupBuyCommit.group_buy_id == GroupBuy.id)
        .filter(GroupBuy.producer_id == producer_id)
    )
    reserved = (
        db.query(RescueOrder.id)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(ProducerLocation.producer_id == producer_id)
    )
    return joined.first() is not None or reserved.first() is not None


def _payments(
    db: Session, producer_id: UUID, month: Month, last: Month | None = None
) -> list[PaymentRow]:
    """The payments of `month`, or of every month from it to `last`."""
    rows = (
        db.query(ProductOrderPayment, ProductOrder)
        .join(ProductOrder, ProductOrder.id == ProductOrderPayment.order_id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrderPayment.paid_on >= month.start().date(),
            ProductOrderPayment.paid_on < (last or month).next().start().date(),
        )
        .order_by(ProductOrderPayment.paid_on, ProductOrderPayment.created_at)
        .limit(MAX_PAYMENTS + 1)
        .all()
    )
    return [
        {
            "paid_on": payment.paid_on,
            "customer_name": order.customer_name,
            "order_day": _israel_day(order.slot_start),
            "method": payment.method,
            "amount_agorot": int(payment.amount_agorot),
        }
        for payment, order in rows
    ]


def month_report(db: Session, producer_id: UUID, month: Month) -> dict[str, Any]:
    """The month's numbers. The cost and «נשאר» add up only the orders that
    have a figure (order_margin); the others are counted in without_cost so
    the owner knows the sum is partial. Received counts payments by the day
    they were paid, as an עוסק פטור reports income."""
    orders = _orders(db, producer_id, month)
    payments = _payments(db, producer_id, month)
    # A cut list would send the accountant a wrong sum with no sign of it:
    # past the cap the month is refused, never truncated (review, MEH-3962).
    if len(orders) > MAX_ORDERS or len(payments) > MAX_PAYMENTS:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=TOO_MANY_DETAIL
        )
    margins = [order_margin(order) for order in orders]
    known = [m for m in margins if m is not None]
    accepted, cancelled = (
        _cancellations(db, producer_id, month)
        if pricing.CANCELLATIONS_SHOWN
        else (None, None)
    )
    cost = sum(m["materials_agorot"] + m["labour_agorot"] for m in known)
    return {
        "month": month.label(),
        "orders": len(orders),
        "total_agorot": sum(to_pay_agorot(order) for order in orders),
        "received_agorot": sum(p["amount_agorot"] for p in payments),
        "cost_agorot": cost if known else None,
        "left_agorot": sum(m["left_agorot"] for m in known) if known else None,
        "without_cost": len(margins) - len(known),
        "payments": payments,
        "top_products": _top_products(orders),
        "channels": _channels(orders),
        "accepted_orders": accepted,
        "cancelled_by_business": cancelled,
        "has_reservations": _has_reservations(db, producer_id),
    }
