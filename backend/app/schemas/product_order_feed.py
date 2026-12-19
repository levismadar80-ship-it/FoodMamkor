# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_feed (schemas)
Purpose:  MEH-3962 — the owner's private calendar link: whether one is live,
          and the link itself, returned once when it is made.
Related:  routers/product_order_feed.py
History:  MEH-3962 (creation, 09/12/2026)
"""

from datetime import datetime

from pydantic import BaseModel


class OrderFeedStateOut(BaseModel):
    active: bool
    created_at: datetime | None = None


class OrderFeedLinkOut(BaseModel):
    url: str
