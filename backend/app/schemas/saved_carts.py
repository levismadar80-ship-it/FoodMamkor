"""
Module:   saved_carts (schemas)
Purpose:  Bodies of the saved-cart and cart-reminder routes (Refs MEH-4069).
Does NOT: check the picks against a menu: the cart is the buyer's draft, and
          the reminder re-reads the menu before it lists anything
          (services/cart_reminder.orderable_lines).
History:  Refs MEH-4069 (creation, 14/12/2026)
"""

from pydantic import BaseModel, Field, field_validator

from app.models.product_orders import (
    PRODUCT_ORDER_MAX_LINES,
    PRODUCT_ORDER_MAX_QTY_PER_ITEM,
)

# A line key is product[~variant[~options]] (frontend/lib/product-variants.js
# lineKey): two UUIDs and up to a few option ids. Long enough, never unbounded.
MAX_KEY_LENGTH = 400


class SavedCartIn(BaseModel):
    picks: dict[str, int] = Field(max_length=PRODUCT_ORDER_MAX_LINES)

    @field_validator("picks")
    @classmethod
    def _lines(cls, picks: dict[str, int]) -> dict[str, int]:
        for key, qty in picks.items():
            if not key or len(key) > MAX_KEY_LENGTH:
                raise ValueError("שורה בסל אינה תקינה")
            if qty < 1 or qty > PRODUCT_ORDER_MAX_QTY_PER_ITEM:
                raise ValueError("כמות בסל אינה תקינה")
        return picks


class CartReminderOut(BaseModel):
    on: bool


class CartReminderUnsubscribeIn(BaseModel):
    token: str = Field(min_length=1, max_length=2048)
