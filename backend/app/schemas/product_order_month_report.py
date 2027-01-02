# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_month_report (schemas)
Purpose:  MEH-3962 — the shape of «סיכום החודש»: the month's sums and the
          payments recorded in it, for the owner's summary and her
          accountant's file.
Related:  services/product_order_month_report.py (builds it)
History:  MEH-3962 (creation, 09/12/2026) · MEH-4572 (top_products) ·
          MEH-3962 follow-up (OrdersExportOut, 25/12/2026)
"""

from datetime import date
from typing import Literal

from pydantic import BaseModel

from app.schemas.product_order_payments import PaymentMethod


class MonthPaymentOut(BaseModel):
    paid_on: date
    customer_name: str
    order_day: date
    method: PaymentMethod
    amount_agorot: int


class MonthTopProductOut(BaseModel):
    name: str
    variant_name: str | None
    qty: int
    total_agorot: int


class OrdersMonthOut(BaseModel):
    month: str
    orders: int
    total_agorot: int
    received_agorot: int
    # None when no order of the month has a cost to count.
    cost_agorot: int | None
    left_agorot: int | None
    without_cost: int
    payments: list[MonthPaymentOut]
    # MEH-4572: up to five, largest sum first; [] for a month with no lines.
    top_products: list[MonthTopProductOut]
    # MEH-4575: the month's site orders by way in (qr, wa, ig, fb, other).
    channels: dict[str, int]
    # MEH-3180: site orders due in the month that were accepted, and those of
    # them the business cancelled itself. None while pricing.CANCELLATIONS_SHOWN is off.
    accepted_orders: int | None = None
    cancelled_by_business: int | None = None
    # A group-buy join or a bag, ever: such a business has an orders file too.
    has_reservations: bool = False


class ExportItemOut(BaseModel):
    # None: a surprise bag, which has no product name.
    name: str | None
    variant_name: str | None
    qty: int
    # "100g" makes qty a count of 100-gram portions. None: a join or a bag.
    price_unit: str | None = None


class ExportOrderOut(BaseModel):
    kind: Literal["product", "group_buy", "rescue"]
    # None: a group buy with no pickup time.
    order_day: date | None
    ordered_on: date
    # A product order has a name; a join or a bag has only its pickup code.
    customer_name: str | None
    pickup_code: str | None
    status: str
    # None: a join or a bag. A handed parcel left, it did not arrive.
    fulfilment: str | None
    source: Literal["site", "owner"]
    items: list[ExportItemOut]
    # None: a group whose price can still drop until it closes.
    total_agorot: int | None
    # None: a join or a bag, whose payment the site does not record.
    paid_agorot: int | None


class OrdersExportOut(BaseModel):
    """«הורדת קבצים»: every order of a month or a year, and its payments."""

    orders: list[ExportOrderOut]
    payments: list[MonthPaymentOut]
