# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_slot_alerts (schemas)
Purpose:  The shapes of «לעדכן אותי אם יתפנה»: the slot a buyer asks about,
          named as the order menu names it, and the ones she waits for.
History:  MEH-3216 follow-up (creation, 15/12/2026)
"""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.product_order_offer import Fulfilment


class SlotAlertIn(BaseModel):
    """One slot of the menu's `full_slots`: its start and place."""

    start: datetime
    fulfilment: Fulfilment
    location_id: UUID | None = None
    zone_name: str | None = Field(default=None, max_length=40)


class SlotAlertOut(BaseModel):
    start: datetime  # UTC, with offset
    fulfilment: Fulfilment
    location_id: UUID | None = None
    zone_name: str | None = None


class MySlotAlertsOut(BaseModel):
    alerts: list[SlotAlertOut]
