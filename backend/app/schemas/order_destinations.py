"""
Module:   schemas/order_destinations
Purpose:  Request and response shapes of the order-destination routes, admin
          and owner (ADR-045).
Does NOT: validate the address itself; the router canonicalises it
          (services/order_destinations.py `canonical_address`).
History:  MEH-4424 (creation)
"""

from datetime import datetime
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

OrdersScope = Literal["all", "point", "deliveries"]


class OrdersScopeIn(BaseModel):
    """Which orders a helper gets (services/order_scope.py): an address
    (here) or a staff member (schemas/producer_staff.py)."""

    # Left out: «point» when a point is sent, else every order.
    orders_scope: OrdersScope | None = None
    pickup_location_id: UUID | None = None


class OrdersScopeChange(OrdersScopeIn):
    """A change names its choice: an empty body must not widen to every order."""

    @model_validator(mode="after")
    def _names_a_choice(self) -> Self:
        if not self.model_dump(exclude_none=True):
            raise ValueError("בחרו אילו הזמנות")
        return self


class OrderDestinationChange(OrdersScopeChange):
    """What the owner may change on an address she added: which orders, and
    when they are sent. A field left out stays as it is."""

    step: Literal[1, 2] | None = None


class OrderDestinationCreate(OrdersScopeIn):
    channel: Literal["whatsapp", "email"]
    address: str = Field(..., min_length=3, max_length=254)
    label: str | None = Field(None, max_length=60)
    # 1: with the order. 2: a backup, only when the business has not answered
    # by its own reminder (services/order_destination_outbox.py `owe_born`).
    step: Literal[1, 2] = 1


class OrderDestinationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    channel: str
    address: str
    label: str | None
    step: int
    # A default, so a page newer than the server still reads its answer.
    orders_scope: OrdersScope = "all"
    pickup_location_id: UUID | None
    verified_at: datetime | None
    failures: int
    paused_at: datetime | None
    pause_reason: str | None
    created_at: datetime


class OrderDestinationStarted(BaseModel):
    """MEH-4432: an owner's add (or a fresh code). For WhatsApp the screen
    shows `verify_code` and `verify_link` (wa.me to our number, the code in
    the text); for email `email_sent` says the confirmation email went out
    (False: one went out less than 10 minutes ago, or the send failed).
    `verify_link` is None when our WhatsApp number could not be read."""

    destination: OrderDestinationOut
    verify_code: str | None = None
    verify_link: str | None = None
    email_sent: bool = False


class OrderDestinationSampleOut(BaseModel):
    """MEH-4432: a sample order sent to a confirmed destination. `sent` is
    False when the send failed (or was skipped outside production)."""

    sent: bool


class OrderDestinationVerifyIn(BaseModel):
    token: str = Field(..., min_length=1, max_length=256)
