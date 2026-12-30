# guard-ok: typed below; Sapir adds this file to [tool.mypy].files (pyproject.toml is hers)
"""
Module:   product_bulk_price (schemas)
Purpose:  «שינוי מחיר לכמה מוצרים»: which products, how much up or down, and
          each price before and after.
Does NOT: compute a price (services/product_bulk_price.py). The page shows
          what the server answers and has no rounding of its own.
"""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.limits import MAX_PRODUCTS
from app.schemas.product_sale import MultiBuyOut, QtyDiscountStep

# A drop of 100% would leave no price.
MAX_PERCENT = 90
MAX_AMOUNT_AGOROT = 1_000_000


class BulkPriceIn(BaseModel):
    """One change for every product named: an amount or a percent."""

    model_config = ConfigDict(extra="forbid")

    product_ids: list[UUID] = Field(..., min_length=1, max_length=MAX_PRODUCTS)
    direction: Literal["up", "down"]
    amount_agorot: int | None = Field(None, ge=1, le=MAX_AMOUNT_AGOROT)
    percent: int | None = Field(None, ge=1, le=MAX_PERCENT)

    @model_validator(mode="after")
    def _one_way(self) -> BulkPriceIn:
        if (self.amount_agorot is None) == (self.percent is None):
            raise ValueError("צריך לבחור שינוי בשקלים או באחוזים")
        return self


class BulkPriceSaveIn(BulkPriceIn):
    # `seen` of the preview the owner looked at.
    seen: str = Field(..., min_length=1, max_length=64)


class PriceStep(BaseModel):
    """One price of the product. `name`: the size it belongs to, None for the
    product's own; `up_to`: the «עד» of a price range."""

    name: str | None = None
    up_to: bool = False
    before_agorot: int
    after_agorot: int


class BulkPriceRow(BaseModel):
    product_id: UUID
    prices: list[PriceStep]
    # Why this product stays as it is; None = it changes.
    problem: Literal["no_price", "out_of_range", "same"] | None = None
    # A running sale ends with the regular price (models/catalog.py listener).
    ends_sale: bool = False
    # The quantity deal a buyer gets after the save, None = none; and whether
    # that is a change: «3 ב-100» is cheaper again, or no longer cheaper.
    multi_buy: MultiBuyOut | None = None
    qty_discounts: list[QtyDiscountStep] | None = None
    shows_deal: bool = False
    hides_deal: bool = False


class BulkPricePreviewOut(BaseModel):
    rows: list[BulkPriceRow]
    seen: str
