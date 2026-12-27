# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""Shapes of «כרטיסייה ללקוחות» (routers/product_order_punch.py): the business's
settings, and the mark that a gift was handed over."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.product_orders import (
    PUNCH_CARD_MAX_NEEDED,
    PUNCH_CARD_MIN_NEEDED,
    PUNCH_CARD_REWARD_MAX,
)
from app.schemas.product_order_buy import OwnerPunchCardOut


class PunchCardIn(BaseModel):
    """The whole card, as the settings screen saves it."""

    model_config = ConfigDict(extra="forbid")

    active: bool
    needed: int | None = Field(..., ge=PUNCH_CARD_MIN_NEEDED, le=PUNCH_CARD_MAX_NEEDED)
    reward: str | None = Field(..., max_length=PUNCH_CARD_REWARD_MAX)

    @field_validator("reward")
    @classmethod
    def _one_line(cls, value: str | None) -> str | None:
        """One line on a card: spaces and line breaks collapse, blank is none."""
        return " ".join(value.split()) or None if value is not None else None


class PunchCardOut(BaseModel):
    active: bool
    needed: int | None
    reward: str | None
    # Orders handed before it do not count.
    started_at: datetime | None
    stopped_at: datetime | None
    # Customers whose card is full and whose gift was not handed over yet.
    gifts_owed: int


class PunchGiftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    given: bool = True


class PunchGiftOut(BaseModel):
    """The mark on the order that filled the card, and the customer's card now."""

    order_id: UUID
    punch_gift_at: datetime | None
    # The gift was marked before this request: it is not to be given again.
    already_given: bool
    punch_card: OwnerPunchCardOut | None
