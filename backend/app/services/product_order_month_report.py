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
History:  MEH-3962 (creation, 09/12/2026)
"""

from datetime import UTC, date, datetime
from typing import Any, TypedDict
from uuid import UUID

from sqlalchemy.orm import Session, selectinload

from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import ProductOrder
from app.services.billing_summary import Month
from app.services.product_order_margin import order_margin
from app.services.product_order_payments import to_pay_agorot
from app.utils.clock import ISRAEL_TZ

# Not on the calendar at all (A's rule), and a no-show is not a sale.
NOT_COUNTED = ("declined", "cancelled", "expired", "no_show")
# One month of a small business; a cap keeps one response bounded.
MAX_ORDERS = 5000
MAX_PAYMENTS = 5000


class PaymentRow(TypedDict):
    paid_on: date
    customer_name: str
    order_day: date
    method: str
    amount_agorot: int


def _utc_naive(moment: datetime) -> datetime:
    """The month edge (Israel time), as the naive UTC the columns store."""
    return moment.astimezone(UTC).replace(tzinfo=None)


def _israel_day(when: datetime) -> date:
    return when.replace(tzinfo=UTC).astimezone(ISRAEL_TZ).date()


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
        .limit(MAX_ORDERS)
        .all()
    )


def _payments(db: Session, producer_id: UUID, month: Month) -> list[PaymentRow]:
    rows = (
        db.query(ProductOrderPayment, ProductOrder)
        .join(ProductOrder, ProductOrder.id == ProductOrderPayment.order_id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrderPayment.paid_on >= month.start().date(),
            ProductOrderPayment.paid_on < month.next().start().date(),
        )
        .order_by(ProductOrderPayment.paid_on, ProductOrderPayment.created_at)
        .limit(MAX_PAYMENTS)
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
    margins = [order_margin(order) for order in orders]
    known = [m for m in margins if m is not None]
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
    }
