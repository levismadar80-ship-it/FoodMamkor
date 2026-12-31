# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_gift (schemas)
Purpose:  MEH-4876 — an order sent as a gift: who receives it, on which phone
          the delivery is arranged, and an optional greeting.
Does NOT: change who the buyer is. Her name, verified phone, messages and
          payment stay hers; nothing is ever sent to the recipient's phone.
Related:  schemas/product_order_buy.py (OrderCreateIn.gift),
          services/product_order_gift.py (the lines a business reads)
History:  MEH-4876 (creation, 26/12/2026)
"""

import re

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api_errors import api_error_detail
from app.market import MARKET
from app.utils.phone import split_number
from app.validation_messages import coded

# users.name and OrderCreateIn.customer_name have the same cap (MEH-4443).
GIFT_NAME_MAX = 200
GIFT_MESSAGE_MAX = 300

GIFT_NAME_DETAIL = api_error_detail(
    "order_gift_name", "צריך למלא את השם של מי שמקבל את המתנה"
)
GIFT_PHONE_DETAIL = api_error_detail(
    "order_gift_phone", "צריך טלפון ישראלי תקין של מי שמקבל את המתנה"
)
GIFT_NEEDS_DELIVERY_DETAIL = api_error_detail(
    "order_gift_needs_delivery", "אפשר לשלוח מתנה רק במשלוח"
)
GIFT_NO_REPEAT_DETAIL = api_error_detail(
    "order_gift_no_repeat", "הזמנה במתנה אי אפשר להזמין כל שבוע"
)

_LETTER = re.compile(r"[א-תa-zA-Z]")
_MIN_LETTERS = 2
# Without the leading 0: a landline has 8 digits, a mobile 9. A landline is
# welcome here, unlike the buyer's own phone: nothing is sent to it.
_NATIONAL_LENGTHS = (8, 9)


def _dialled(national: str) -> bool:
    """Whether the number is whole: a mobile with a digit missing has the
    length of a landline, and no landline area starts with 5."""
    short_mobile = len(national) == _NATIONAL_LENGTHS[0] and national[0] == "5"
    # No Israeli number starts with 0 or 1 after its first 0 («0000000000»).
    real_area = national[:1] not in ("0", "1")
    return len(national) in _NATIONAL_LENGTHS and not short_mobile and real_area


class GiftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recipient_name: str = Field(..., max_length=GIFT_NAME_MAX)
    recipient_phone: str = Field(..., max_length=20)
    message: str | None = Field(default=None, max_length=GIFT_MESSAGE_MAX)

    @field_validator("recipient_name")
    @classmethod
    def _real_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(_LETTER.findall(cleaned)) < _MIN_LETTERS:
            raise coded(GIFT_NAME_DETAIL)
        return cleaned

    @field_validator("recipient_phone")
    @classmethod
    def _israeli_phone(cls, value: str) -> str:
        """Stored like the buyer's: calling code + number, digits only."""
        parts = split_number(value)
        if (
            parts is None
            or parts[0] != MARKET.phone_country_code
            or not _dialled(parts[1])
        ):
            raise coded(GIFT_PHONE_DETAIL)
        return parts[0] + parts[1]

    @field_validator("message")
    @classmethod
    def _collapse(cls, value: str | None) -> str | None:
        return " ".join((value or "").split()) or None


class GiftOut(BaseModel):
    """What the business reads. The buyer's page gets the name only
    (_OrderOut.gift_recipient_name): it opens with a token alone."""

    recipient_name: str
    recipient_phone: str
    message: str | None = None
