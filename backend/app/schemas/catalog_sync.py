"""
Module:    schemas/catalog_sync
Purpose:   The owner's catalog connections (ADR-044) as the API reads and
           writes them: connect a sheet, a connection row, one run's result.
Does NOT:  Describe products (catalog.py).
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class SheetConnectionCreate(BaseModel):
    url: str = Field(min_length=1, max_length=2000)
    # The owner ticked «Mehamakor may read this sheet» (ADR-044 §5).
    consent: bool
    # MEH-4821: she has just imported this sheet, so its products that are
    # already in the shop follow it from now on.
    adopt: bool = False


class CatalogConnectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    kind: Literal["sheet", "csv", "mypips", "shopify", "woocommerce"]
    source_url: str
    status: Literal["active", "paused", "error", "revoked"]
    is_primary: bool
    last_run_at: datetime | None = None
    last_ok_at: datetime | None = None
    failure_count: int = 0


class CatalogRowError(BaseModel):
    row: int
    # missing_name · duplicate · id_too_long · unknown_stock · too_many_rows ·
    # unknown_price (an unknown_stock or unknown_price row is kept: only that
    # cell was not read, and its stock or price is left as it was)
    reason: str


class CatalogRunOut(BaseModel):
    connection: CatalogConnectionOut
    # ok · aborted (the list got much shorter: the connection is paused until
    # the owner runs it again with confirm_shrink)
    outcome: str
    items_seen: int
    items_created: int
    items_updated: int
    items_skipped: int
    row_errors: list[CatalogRowError] = Field(default_factory=list)
    # More bad rows than the 50 listed.
    row_errors_truncated: bool = False
