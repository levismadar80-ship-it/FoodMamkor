"""
Module:   product_sale (schemas)
Purpose:  The sale price as the page reads it, and the owner's request to
          open, change or end one.
Does NOT: hold the rules (services/product_sale.py) — the server alone says
          what «במקום» is; a request never carries a prior price.
"""

from datetime import datetime

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


class ProductSaleOut(BaseModel):
    """A running sale: the price now, the regular price it replaces, the end."""

    price_agorot: int
    regular_agorot: int
    ends_at: datetime


class ProductSaleIn(BaseModel):
    """Open a sale, or change the running one. No prior price: the server
    takes the product's own regular price, and a body that sends one is
    refused (422)."""

    model_config = ConfigDict(extra="forbid")

    price_agorot: int = Field(..., ge=1, le=1_000_000)
    ends_at: AwareDatetime
