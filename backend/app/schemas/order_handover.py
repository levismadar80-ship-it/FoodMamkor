# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   order_handover (schemas)
Purpose:  MEH-4232 — the owner's link to one list of orders, and what the
          person who opens that link may see.
Does NOT: carry a note, a surname or a phone to a pickup host: a field that is
          not declared here cannot leave the route.
Related:  routers/order_handover.py, services/order_handover.py
History:  MEH-4232 (creation, 22/12/2026)
"""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.product_order_buy import Fulfilment


class HandoverListIn(BaseModel):
    """Which list: the day, pickup or delivery, and the place as the day
    sheet names it ("" = the list with no place name)."""

    model_config = ConfigDict(extra="forbid")

    day: date
    fulfilment: Fulfilment
    place: str = Field(default="", max_length=255)


class HandoverLinkStateOut(BaseModel):
    active: bool
    expires_at: datetime | None = None


class HandoverLinkOut(BaseModel):
    url: str
    expires_at: datetime


class HandoverTokenIn(BaseModel):
    """In the body, never in the URL, like BuyerRefIn."""

    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=20, max_length=100)


class HandoverOptionOut(BaseModel):
    name: str
    qty: int = 1


class HandoverItemOut(BaseModel):
    name: str
    variant_name: str | None = None
    options: list[HandoverOptionOut] = []
    qty: int
    price_unit: str


class HandoverOrderOut(BaseModel):
    # A pickup host gets the first name only; a driver the full name.
    customer_name: str
    fulfilment: Literal["pickup", "delivery", "shipping"]
    slot_start: datetime
    slot_end: datetime
    time_coordinated: bool
    handover_start: datetime | None = None
    handover_end: datetime | None = None
    items: list[HandoverItemOut]
    is_custom: bool
    guests: int | None = None
    # What is still to be paid at the door; None = nothing to collect.
    collect_agorot: int | None = None
    collect_is_estimate: bool = False
    # Pickup only: the four digits the buyer says.
    pickup_code: str | None = None
    # Delivery only.
    customer_phone: str | None = None
    delivery_address: str | None = None
    delivery_city: str | None = None
    # MEH-4876: the name and phone above are the recipient's; nothing to collect.
    is_gift: bool = False


class HandoverListOut(BaseModel):
    business_name: str
    day: date
    fulfilment: Fulfilment
    place_label: str | None = None
    expires_at: datetime
    orders: list[HandoverOrderOut]
