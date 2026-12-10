"""
Module:   product_order_payments
Purpose:  Request/response shapes for a business's payment log on an order
          (MEH-3962): one payment in, one payment out.
Touches:  No side effects. Pure Pydantic.
Does NOT: carry the order: POST/DELETE answer with BusinessOrderOut
          (schemas/product_order_buy.py), which holds `payments` and
          `paid_agorot`. Does NOT appear in any buyer shape.
Related:  routers/product_order_payments.py, models/product_order_payments.py
History:  MEH-3962 (creation, 09/12/2026)
"""

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.product_order_payments import MAX_PAYMENT_AGOROT

PaymentMethod = Literal["bit", "paybox", "bank_transfer", "cash", "credit_card"]


class OrderPaymentIn(BaseModel):
    """One payment. No day = today in Israel."""

    model_config = ConfigDict(extra="forbid")

    amount_agorot: int = Field(..., ge=1, le=MAX_PAYMENT_AGOROT)
    method: PaymentMethod
    paid_on: date | None = None


class OrderPaymentOut(BaseModel):
    id: str
    amount_agorot: int
    method: PaymentMethod
    paid_on: date
