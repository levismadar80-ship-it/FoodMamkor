"""
Module:   product_order_practice (schemas)
Purpose:  The body and answer of «הזמנת ניסיון»: the order the owner sent from
          her own preview, the steps she took on it, and what each side sees.
Does NOT: accept what a practice order may not do (mark a product «אזל»,
          propose a change, cancel): such a field or action is a 422.
Related:  app/services/product_order_practice.py
History:  Refs MEH-3746 (creation)
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.product_order_buy import (
    BusinessOrderOut,
    BuyerOrderOut,
    ConfirmIn,
    HandedIn,
    NoteIn,
    OrderCreateIn,
)

PracticeAction = Literal["confirm", "decline", "ready", "handed"]
# The longest walk: confirm, ready, handed.
PRACTICE_MAX_STEPS = 3


class PracticeStepIn(ConfirmIn, NoteIn, HandedIn):
    """One tap: the action and whatever its own button would send with it."""

    model_config = ConfigDict(extra="forbid")

    action: PracticeAction


class PracticeOrderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    order: OrderCreateIn
    # All the steps so far, oldest first: nothing is stored between taps.
    steps: list[PracticeStepIn] = Field(
        default_factory=list, max_length=PRACTICE_MAX_STEPS
    )


class PracticeOrderOut(BaseModel):
    business: BusinessOrderOut
    buyer: BuyerOrderOut
