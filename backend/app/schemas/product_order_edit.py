"""
Module:   product_order_edit (schemas)
Purpose:  The body of «עריכת ההזמנה» (Shopify-style order edit, 26/12/2026):
          the business keeps some of the order's lines (each with its new
          quantity), and may add menu lines and lines that are not on the menu.
          A line it does not list in `keep` comes off the order.
Does NOT: carry a price for a menu line: the server prices it from the
          product, as for any order. Does NOT carry a status move.
Related:  app/services/product_order_edit.py, app/routers/product_order_edit.py
History:  Created 26/12/2026 (Shopify ideas thread, Sapir's go 26/12 22:23 IL)
"""

from datetime import time
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.product_orders import (
    PRODUCT_ORDER_MAX_LINES,
    PRODUCT_ORDER_MAX_QTY_PER_ITEM,
)
from app.schemas.product_order_buy import OrderLineIn, _no_twin_lines
from app.schemas.product_order_owner_add import FreeLineIn, _cap_free
from app.schemas.product_orders import MAX_MIN_ORDER_AGOROT


class KeptLineIn(BaseModel):
    """A line already on the order, by its id, with the quantity it keeps."""

    model_config = ConfigDict(extra="forbid")

    line_id: UUID
    qty: int = Field(..., ge=1, le=PRODUCT_ORDER_MAX_QTY_PER_ITEM)


class OrderEditIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The lines and quantities the form was opened on. A line added or changed
    # since, by the staff or an AI app, refuses the edit: `keep` alone would
    # quietly undo it.
    seen: list[KeptLineIn] = Field(..., max_length=PRODUCT_ORDER_MAX_LINES)
    keep: list[KeptLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    items: list[OrderLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    free_items: list[FreeLineIn] = Field(
        default_factory=list, max_length=PRODUCT_ORDER_MAX_LINES
    )
    # The new final price, for an order whose final price was already set and
    # whose change touches a line priced as an estimate (a range or a weight):
    # what that line now costs is hers to say.
    final_total_agorot: int | None = Field(default=None, ge=0, le=MAX_MIN_ORDER_AGOROT)

    @field_validator("free_items", mode="before")
    @classmethod
    def _cap_free_in_hebrew(cls, value: object) -> object:
        return _cap_free(value)

    @model_validator(mode="after")
    def _well_formed(self) -> "OrderEditIn":
        ids = [str(line.line_id) for line in self.keep]
        if len(set(ids)) != len(ids):
            raise ValueError("אותה שורה מופיעה פעמיים")
        _no_twin_lines(self.items)
        return self


class OrderFreeDeliveryOut(BaseModel):
    """The products' sum from which this order's delivery becomes free; None
    when it pays no fee, or nothing makes it free."""

    free_above_agorot: int | None


class OrderLateIn(BaseModel):
    """MEH-4035 «מתעכבים?»: the new start, an Israel wall-clock hour on the
    order's own day. The end follows: the window keeps its length."""

    model_config = ConfigDict(extra="forbid")

    starts: time
