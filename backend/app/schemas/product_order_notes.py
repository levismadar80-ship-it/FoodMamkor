"""
Module:   product_order_notes
Purpose:  Request/response shapes for a business's private notes (MEH-4038):
          the note on one order and the note on one customer.
Touches:  No side effects. Pure Pydantic.
Does NOT: carry the order view — PUT …/owner-note answers with
          BusinessOrderOut (schemas/product_order_buy.py), which now holds
          `owner_note`. Does NOT appear in any buyer shape.
Related:  app/routers/product_order_notes.py, app/models/product_order_notes.py
History:  MEH-4038 (creation, 30/11/2026)
"""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.product_order_notes import OWNER_NOTE_MAX
from app.schemas.seen import SeenMixin


def _stripped(value: str | None) -> str | None:
    """Trimmed; blank is no note. Inner line breaks are kept: it is a note."""
    if value is None:
        return None
    return value.strip() or None


class OwnerNoteIn(SeenMixin):
    """The note on one order. `null` or blank clears it."""

    model_config = ConfigDict(extra="forbid")

    note: str | None = Field(default=None, max_length=OWNER_NOTE_MAX)

    @field_validator("note")
    @classmethod
    def _clean(cls, value: str | None) -> str | None:
        return _stripped(value)


class CustomerNoteIn(SeenMixin):
    """The note on one customer, named by the phone the customer list sent."""

    model_config = ConfigDict(extra="forbid")

    phone: str = Field(..., min_length=1, max_length=20)
    note: str | None = Field(default=None, max_length=OWNER_NOTE_MAX)

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return value.strip()

    @field_validator("note")
    @classmethod
    def _clean(cls, value: str | None) -> str | None:
        return _stripped(value)


class CustomerNoteOut(BaseModel):
    phone: str
    note: str | None
