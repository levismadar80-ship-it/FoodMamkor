# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   favorites_share (schemas)
Purpose:  MEH-4783 — the owner's view of their share link, and what the link
          shows.
Does NOT: carry anything about the owner in the public answer.
Related:  routers/favorites_share.py
History:  MEH-4783 (creation, 23/12/2026)
"""

from pydantic import BaseModel

from app.schemas.schemas import ProducerListOut


class FavoritesShareOut(BaseModel):
    """`token` is null while the list is private."""

    token: str | None = None


class SharedFavoritesOut(BaseModel):
    businesses: list[ProducerListOut]
