"""
Module:   product_sale (schemas)
Purpose:  The sale price as the page reads it, and the owner's request to
          open, change or end one.
Does NOT: hold the rules (services/product_sale.py) — the server alone says
          what «במקום» is; a request never carries a prior price.
"""

from datetime import datetime
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator


class SaleSizeOut(BaseModel):
    """One size during a percent sale: its price now and its regular price."""

    id: UUID
    price_agorot: int
    regular_agorot: int


class ProductSaleOut(BaseModel):
    """A running sale: the price now, the regular price it replaces, the end.

    A percent off a product whose sizes have their own prices also carries the
    percent and every size; the two prices are then the cheapest size's."""

    price_agorot: int
    regular_agorot: int
    ends_at: datetime
    percent: int | None = None
    sizes: list[SaleSizeOut] | None = None


class MultiBuyOut(BaseModel):
    """«3 ב-100»: `qty` of the product cost `price_agorot` together."""

    qty: int
    price_agorot: int


class MultiBuyIn(BaseModel):
    """Set or change the deal. The server checks it is below the regular
    price of that many (services/product_multi_buy.py)."""

    model_config = ConfigDict(extra="forbid")

    qty: int = Field(..., ge=2, le=20)
    price_agorot: int = Field(..., ge=1, le=1_000_000)


class QtyDiscountStep(BaseModel):
    """`percent` off every unit of the product from `min_qty` units up."""

    model_config = ConfigDict(extra="forbid")

    # An order holds up to 99 of an item (PRODUCT_ORDER_MAX_QTY_PER_ITEM).
    min_qty: int = Field(..., ge=2, le=99)
    percent: int = Field(..., ge=1, le=90)


class QtyDiscountIn(BaseModel):
    """Set or replace the percent steps, lowest quantity first. More units
    must give a bigger discount, or the later step is a mistake."""

    model_config = ConfigDict(extra="forbid")

    steps: list[QtyDiscountStep] = Field(..., min_length=1, max_length=3)

    @model_validator(mode="after")
    def _rising(self) -> "QtyDiscountIn":
        for low, high in zip(self.steps, self.steps[1:]):
            if high.min_qty <= low.min_qty or high.percent <= low.percent:
                raise ValueError("כל מדרגה צריכה כמות גדולה יותר והנחה גדולה יותר")
        return self


class ProductSaleIn(BaseModel):
    """Open a sale, or change the running one. No prior price: the server
    takes the product's own regular price, and a body that sends one is
    refused (422). A price for a product with one price; a percent for one
    whose sizes have their own."""

    model_config = ConfigDict(extra="forbid")

    price_agorot: int | None = Field(None, ge=1, le=1_000_000)
    percent: int | None = Field(None, ge=1, le=90)
    ends_at: AwareDatetime

    @model_validator(mode="after")
    def _one_of_them(self) -> "ProductSaleIn":
        if (self.price_agorot is None) == (self.percent is None):
            raise ValueError("צריך מחיר מבצע או אחוז הנחה, אחד מהם")
        return self
