"""
Module:   product_order_sold_out (schemas)
Purpose:  The body and answer of «נגמר» for a day (MEH-4296).
Related:  app/services/product_order_sold_out.py (the move),
          app/routers/product_order_business.py (POST /sold-out)
History:  MEH-4296 (creation, 16/12/2026)
"""

from datetime import date
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.schemas.product_order_buy import BusinessOrderOut


class SoldOutIn(BaseModel):
    """The product that ran out and the Israel day it ran out for."""

    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    day: date


class SoldOutOut(BaseModel):
    """changed: orders the product came off (they stay open, total lowered).
    closed: orders that held only it (declined or cancelled, buyer told).
    skipped: orders left for her card (a proposal waiting, a weighed line
    already priced). emailed: how many of `changed` the site emails the buyer of
    (MEH-4467). marked: the product is now «אזל כרגע» (owner only)."""

    changed: list[BusinessOrderOut]
    closed: list[BusinessOrderOut]
    skipped: int
    emailed: int = 0
    marked: bool
