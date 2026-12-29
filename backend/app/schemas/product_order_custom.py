"""
Module:   product_order_custom (schemas)
Purpose:  The buyer's custom request («בקשה להזמנה אישית», MEH-4390): a day,
          how many guests, what she wants in her words, an optional photo,
          and the same contact and phone proof as an order.
Does NOT: carry a price or lines. The business answers with a price through
          a proposal the buyer accepts (services/product_order_actions.py).
Related:  app/services/product_order_custom.py; schemas/product_order_buy.py
          (OrderCreateIn, whose contact fields and validators this reuses).
History:  MEH-4390 (creation; parent MEH-4389).
"""

from datetime import date
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.validation_messages import coded
from app.api_errors import api_error_detail
from app.models.product_orders import CUSTOM_REQUEST_MAX_GUESTS
from app.schemas.product_order_buy import (
    DELIVERY_NEEDS_ADDRESS_DETAIL,
    NAME_DETAIL,
    ORDER_NOTE_MAX,
    Fulfilment,
    _clean,
    _MIN_NAME_LETTERS,
    _MIN_NOTE_LETTERS,
)
from app.schemas.identity_check import count_letters
from app.services.sanitization import person_name

REQUEST_TEXT_DETAIL = api_error_detail(
    "custom_request_text_needed", "צריך לכתוב מה תרצו שנכין"
)
GUESTS_DETAIL = api_error_detail(
    "custom_request_guests",
    "מספר המוזמנים צריך להיות בין 1 ל-{max}",
    max=CUSTOM_REQUEST_MAX_GUESTS,
)


class CustomRequestIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    producer_id: UUID
    day: date
    guests: int
    text: str = Field(..., max_length=ORDER_NOTE_MAX)
    image_url: str | None = Field(default=None, max_length=500)
    fulfilment: Fulfilment
    customer_name: str = Field(..., max_length=200)  # MEH-4443: as users.name
    phone: str = Field(..., max_length=20)
    # As OrderCreateIn: optional only for a logged-in buyer whose verified
    # account phone is `phone` (MEH-3680).
    code: str | None = Field(default=None, pattern=r"^[0-9]{6}$")
    delivery_city: str | None = Field(default=None, max_length=100)
    delivery_address: str | None = Field(default=None, max_length=300)
    idempotency_key: UUID

    @field_validator("guests")
    @classmethod
    def _guests_in_range(cls, value: int) -> int:
        if not 1 <= value <= CUSTOM_REQUEST_MAX_GUESTS:
            raise coded(GUESTS_DETAIL)
        return value

    @field_validator("text")
    @classmethod
    def _real_text(cls, value: str) -> str:
        # MEH-555: free text an owner reads needs at least three letters.
        cleaned = _clean(value) or ""
        if count_letters(cleaned) < _MIN_NOTE_LETTERS:
            raise coded(REQUEST_TEXT_DETAIL)
        return cleaned

    @field_validator("customer_name")
    @classmethod
    def _real_name(cls, value: str) -> str:
        cleaned = person_name(_clean(value) or "")  # MEH-4900
        if count_letters(cleaned) < _MIN_NAME_LETTERS:
            raise coded(NAME_DETAIL)
        return cleaned

    @field_validator("delivery_city", "delivery_address", "image_url")
    @classmethod
    def _collapse(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode="after")
    def _whole_request(self) -> "CustomRequestIn":
        if self.fulfilment == "delivery" and not (
            self.delivery_city and self.delivery_address
        ):
            raise coded(DELIVERY_NEEDS_ADDRESS_DETAIL)
        return self
