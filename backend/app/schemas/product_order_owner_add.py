"""
Module:   product_order_owner_add (schemas)
Purpose:  What the business sends when it adds an order itself: the buyer's
          order body, plus lines that are not on its menu («פריט שלא
          בתפריט»), each with a name, a quantity and the owner's own price.
Does NOT: price a free line from the DB (there is no product), or let a buyer
          send one: the buyer's schemas (product_order_buy.py) forbid the
          field. The lines are built in services/product_order_free_lines.py.
Related:  app/routers/product_order_owner_add.py (the two routes that take it)
History:  MEH-4518 (creation, stage B); MEH-4467 (the hour of a day order)
"""

from datetime import time
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.limits import cap_list
from app.models.product_orders import (
    PRODUCT_ORDER_MAX_LINES,
    PRODUCT_ORDER_MAX_QTY_PER_ITEM,
)
from app.schemas.product_order_buy import (
    TOO_MANY_LINES_DETAIL,
    OrderCreateIn,
    OrderLineIn,
    OrderQuoteIn,
    _clean,
)
from app.schemas.product_orders import MAX_MIN_ORDER_AGOROT
from app.schemas.identity_check import count_letters

FREE_NAME_MIN = 2
FREE_NAME_MAX = 80
FREE_NAME_DETAIL = "לפריט שלא בתפריט צריך שם של שתי אותיות לפחות"
NO_LINES_DETAIL = "צריך להוסיף להזמנה לפחות פריט אחד"


class FreeLineIn(BaseModel):
    """MEH-4518: one line the business adds that is not on its menu."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., max_length=FREE_NAME_MAX)
    qty: int = Field(..., ge=1, le=PRODUCT_ORDER_MAX_QTY_PER_ITEM)
    # The owner's own price for one unit; the order's total cap bounds it too.
    unit_price_agorot: int = Field(..., ge=0, le=MAX_MIN_ORDER_AGOROT)

    @field_validator("name")
    @classmethod
    def _real_name(cls, value: str) -> str:
        cleaned = _clean(value) or ""
        if count_letters(cleaned) < FREE_NAME_MIN:
            raise ValueError(FREE_NAME_DETAIL)
        return cleaned


def _cap_free(value: Any) -> Any:
    return cap_list(value, PRODUCT_ORDER_MAX_LINES, TOO_MANY_LINES_DETAIL)


def _some_lines(items: list[OrderLineIn], free: list[FreeLineIn]) -> None:
    """At least one line of either kind, and no more than the line cap."""
    count = len(items) + len(free)
    if count == 0:
        raise ValueError(NO_LINES_DETAIL)
    if count > PRODUCT_ORDER_MAX_LINES:
        raise ValueError(TOO_MANY_LINES_DETAIL)


class OwnerOrderCreateIn(OrderCreateIn):
    """The order the business adds: menu lines, free lines, or both."""

    items: list[OrderLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    free_items: list[FreeLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    # The hour agreed for a day order (Israel clock), as in ConfirmIn: the
    # order is born confirmed. Required for a day order, ignored otherwise.
    handover_from: time | None = None

    @field_validator("free_items", mode="before")
    @classmethod
    def _cap_free_in_hebrew(cls, value: Any) -> Any:
        return _cap_free(value)

    @model_validator(mode="after")
    def _has_lines(self) -> "OwnerOrderCreateIn":
        _some_lines(self.items, self.free_items)
        return self


class OwnerOrderQuoteIn(OrderQuoteIn):
    """The price the business sees before it adds the order."""

    items: list[OrderLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    free_items: list[FreeLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )

    @field_validator("free_items", mode="before")
    @classmethod
    def _cap_free_in_hebrew(cls, value: Any) -> Any:
        return _cap_free(value)

    @model_validator(mode="after")
    def _has_lines(self) -> "OwnerOrderQuoteIn":
        _some_lines(self.items, self.free_items)
        return self
