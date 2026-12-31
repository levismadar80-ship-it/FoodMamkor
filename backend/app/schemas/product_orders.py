"""
Module:   product_orders
Purpose:  Request/response shapes for a business's on-site ordering settings.
Touches:  No side effects. Pure Pydantic; the table is
          producer_order_settings (app/models/product_orders.py).
Does NOT: carry `alcohol_licensed` on the owner's update shape — only an admin
          may set it (ProducerOrderAlcoholIn). Does NOT model an order yet:
          the order shapes arrive with the public order route (a later stage
          of MEH-3216).
Related:  app/routers/product_orders.py (the three routes),
          app/models/product_orders.py (the bounds these mirror)
History:  MEH-3218 (creation; stage 1 of MEH-3216); MEH-3262 (slot_minutes,
          lead_time_hours); MEH-4012 (time_mode, horizon_days); MEH-4390 (custom_requests,
          custom_lead_days)
"""

import re
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.product_orders import (
    SHIPPING_TRANSIT_DAYS_MAX,
    PRODUCT_ORDER_HORIZON_MAX_DAYS,
    PRODUCT_ORDER_HORIZON_MIN_DAYS,
    PRODUCT_ORDER_MAX_CUTOFF_HOURS,
    PRODUCT_ORDER_MAX_LEAD_HOURS,
    PRODUCT_ORDER_SLOT_MINUTES,
    CUSTOM_REQUEST_DEFAULT_LEAD_DAYS,
    CUSTOM_REQUEST_MAX_LEAD_DAYS,
    SELLER_ADDRESS_MAX,
)
from app.schemas.seen import SeenMixin  # MEH-3625

# Upper bounds that exist only so a typo cannot store nonsense: 500 orders in
# one pickup window, or a 100,000 ₪ minimum order.
MAX_AUTO_CONFIRM_SLOT_CAP = 500
MAX_MIN_ORDER_AGOROT = 10_000_000

SLOT_MINUTES_DETAIL = "אורך מועד יכול להיות חצי שעה, שעה או שעתיים"

AUTO_CONFIRM_NEEDS_CAP_DETAIL = (
    "כדי לאשר הזמנות אוטומטית צריך לקבוע כמה הזמנות אפשר לקבל לכל מועד"
)


# MEH-3216 — Sapir approved NEEDS_ID 19/11 06:05Z.
BUSINESS_ID_NEEDED_DETAIL = "כדי לקבל הזמנות באתר צריך למלא מספר עוסק או תעודת זהות."
BUSINESS_ID_FORMAT_DETAIL = "המספר צריך להיות 9 ספרות."
BUSINESS_ID_CHECK_DETAIL = "המספר לא תקין. כדאי לבדוק אם נפלה טעות בהקלדה."
# MEH-4293 stage 0.
SHIPPING_NEEDS_FEE_DETAIL = (
    "כדי לשלוח לכל הארץ צריך לכתוב כמה עולה המשלוח. משלוח חינם הוא 0."
)
BUSINESS_ID_DIGITS = 9
_BUSINESS_ID_SHORT = (
    8  # a ת״ז-based number typed without its leading zero (shape below)
)
# Spaces (incl. no-break), dashes of every kind and the invisible direction
# marks a paste from a Hebrew document carries.
_BUSINESS_ID_SEPARATORS = re.compile(
    r"[\s\-\u2010-\u2015\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b\ufeff]"
)
_BUSINESS_ID_SHAPE = re.compile(
    rf"[0-9]{{{_BUSINESS_ID_SHORT},{BUSINESS_ID_DIGITS}}}"
)  # ASCII only: the DB CHECK is [0-9]


def normalize_business_id(value: str | None) -> str | None:
    """«51-234567-9» → «512345679», an 8-digit number gets its leading zero
    back, blank → None, any other shape raises. One check for the owner's
    settings and the admin's on-behalf panel (MEH-4022 follow-up)."""
    if value is None:
        return None
    digits = _BUSINESS_ID_SEPARATORS.sub("", value)
    if not digits:
        return None
    if not _BUSINESS_ID_SHAPE.fullmatch(digits):
        raise ValueError(BUSINESS_ID_FORMAT_DETAIL)
    return digits.zfill(BUSINESS_ID_DIGITS)


def mistyped_business_id(new: str | None, saved: str | None) -> bool:
    """True when a number she just typed fails its check digit (ת״ז, עוסק and
    ח״פ share one rule: weights 1,2,1,2…, the digits of the sum divide by 10).
    A number already saved passes, so an old mistake never blocks her from
    changing another setting or switching orders off (MEH-3216)."""
    if not new or new == saved:
        return False
    total = sum(sum(divmod(int(d) * (1 + i % 2), 10)) for i, d in enumerate(new))
    return total == 0 or total % 10 != 0


class ProducerOrderSettingsIn(SeenMixin):
    """What the owner may change. Every field is required: the settings screen
    saves the whole form, so a missing field is a client bug, not "leave it"."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool
    auto_confirm: bool
    # `...` = required, including the nullable ones: omitting a field must not
    # silently clear a saved minimum or reset the cutoff to its default.
    auto_confirm_slot_cap: int | None = Field(..., ge=1, le=MAX_AUTO_CONFIRM_SLOT_CAP)
    cancel_cutoff_hours: int = Field(..., ge=0, le=PRODUCT_ORDER_MAX_CUTOFF_HOURS)
    shabbat_observant: bool
    min_order_agorot: int | None = Field(..., ge=0, le=MAX_MIN_ORDER_AGOROT)
    # MEH-3262: how long one slot is, and how early an order must be sent.
    slot_minutes: int
    lead_time_hours: int = Field(..., ge=0, le=PRODUCT_ORDER_MAX_LEAD_HOURS)
    # MEH-4012: the two optional fields of this shape. A form from before
    # them leaves them out, and the route writes only what was sent
    # (exclude_unset), so an older tab never resets a business to "slots".
    time_mode: Literal["slots", "day"] = "slots"
    horizon_days: int = Field(
        PRODUCT_ORDER_HORIZON_MIN_DAYS,
        ge=PRODUCT_ORDER_HORIZON_MIN_DAYS,
        le=PRODUCT_ORDER_HORIZON_MAX_DAYS,
    )
    # MEH-4390: custom requests («בקשה אישית»). Optional like the two above,
    # for the same reason: a form from before them leaves them as saved.
    custom_requests: bool = False
    custom_lead_days: int = Field(
        CUSTOM_REQUEST_DEFAULT_LEAD_DAYS, ge=1, le=CUSTOM_REQUEST_MAX_LEAD_DAYS
    )
    # Refs MEH-4467: only weekly orders she approved once. Optional like the
    # ones above: a form from before it leaves it as saved.
    auto_confirm_repeats: bool = False
    # MEH-3216: «מספר עוסק או ח״פ». Required in the body like the rest, so an
    # older client cannot clear it by leaving it out; null or blank = none.
    business_id_number: str | None = Field(..., max_length=20)
    # MEH-4467: the address for «פרטי המוכר». Optional like time_mode: a form
    # from before it leaves the saved value. Blank = none, buyers see the city.
    seller_address: str | None = Field(None, max_length=SELLER_ADDRESS_MAX)
    # MEH-4293 stage 0: «משלוח לכל הארץ». Optional like time_mode: a form
    # from before them leaves the saved values (the route uses exclude_unset).
    shipping_enabled: bool = False
    shipping_fee_agorot: int | None = Field(None, ge=0, le=MAX_MIN_ORDER_AGOROT)
    shipping_free_above_agorot: int | None = Field(None, ge=1, le=MAX_MIN_ORDER_AGOROT)
    shipping_transit_days: int | None = Field(None, ge=1, le=SHIPPING_TRANSIT_DAYS_MAX)

    @model_validator(mode="after")
    def _shipping_needs_a_fee(self) -> "ProducerOrderSettingsIn":
        if self.shipping_enabled and self.shipping_fee_agorot is None:
            raise ValueError(SHIPPING_NEEDS_FEE_DETAIL)
        return self

    @field_validator("business_id_number")
    @classmethod
    def _nine_digits(cls, value: str | None) -> str | None:
        """Spaces and dashes are dropped, and an 8-digit number gets its
        leading zero back, so «51-234567-9» and «12345674» are accepted."""
        return normalize_business_id(value)

    @field_validator("seller_address")
    @classmethod
    def _one_line(cls, value: str | None) -> str | None:
        return " ".join((value or "").split()) or None

    @field_validator("slot_minutes")
    @classmethod
    def _slot_minutes_is_one_of_three(cls, value: int) -> int:
        if value not in PRODUCT_ORDER_SLOT_MINUTES:
            raise ValueError(SLOT_MINUTES_DETAIL)
        return value

    @model_validator(mode="after")
    def _auto_confirm_needs_a_cap(self) -> "ProducerOrderSettingsIn":
        # Sapir, 14/11: auto-confirm is "up to N per slot". Without N it would
        # confirm without limit, which is the thing the cap exists to prevent.
        if self.auto_confirm and self.auto_confirm_slot_cap is None:
            raise ValueError(AUTO_CONFIRM_NEEDS_CAP_DETAIL)
        return self

    @model_validator(mode="after")
    def _ordering_needs_a_business_id(self) -> "ProducerOrderSettingsIn":
        # MEH-3216: the order form must show the seller's number (distance-
        # selling disclosure), so ordering cannot be on without it.
        if self.enabled and not self.business_id_number:
            raise ValueError(BUSINESS_ID_NEEDED_DETAIL)
        return self


class ProducerOrderAlcoholIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alcohol_licensed: bool


class ProducerOrderSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    producer_id: UUID
    enabled: bool
    auto_confirm: bool
    auto_confirm_slot_cap: int | None
    auto_confirm_repeats: bool = False
    cancel_cutoff_hours: int
    shabbat_observant: bool
    min_order_agorot: int | None
    slot_minutes: int
    lead_time_hours: int
    time_mode: str = "slots"
    horizon_days: int = PRODUCT_ORDER_HORIZON_MIN_DAYS
    custom_requests: bool = False
    custom_lead_days: int = CUSTOM_REQUEST_DEFAULT_LEAD_DAYS
    alcohol_licensed: bool
    business_id_number: str | None
    seller_address: str | None = None
    # MEH-3216 follow-up: buyers waiting for one of her full times to free
    # up («לעדכן אותי במייל אם יתפנה»), so she can tell whether to raise
    # her cap. Read-only; not in the form she saves.
    slot_alerts_waiting: int = 0
    # MEH-4293 stage 0.
    shipping_enabled: bool = False
    shipping_fee_agorot: int | None = None
    shipping_free_above_agorot: int | None = None
    shipping_transit_days: int | None = None
