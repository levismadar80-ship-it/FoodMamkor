"""
Module:   schemas/order_destinations
Purpose:  Request and response shapes of the admin order-destination routes
          (ADR-045 phase 1).
Does NOT: validate the address itself; the router canonicalises it
          (routers/admin_order_destinations.py `_canonical_address`).
History:  MEH-4424 (creation)
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class OrderDestinationCreate(BaseModel):
    channel: Literal["whatsapp", "email"]
    address: str = Field(..., min_length=3, max_length=254)
    label: str | None = Field(None, max_length=60)
    step: Literal[1, 2] = 1
    pickup_location_id: UUID | None = None


class OrderDestinationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    channel: str
    address: str
    label: str | None
    step: int
    pickup_location_id: UUID | None
    verified_at: datetime | None
    failures: int
    paused_at: datetime | None
    pause_reason: str | None
    created_at: datetime
