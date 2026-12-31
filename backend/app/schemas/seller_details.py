# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   schemas/seller_details
Purpose:  The answer of the five `…/seller` routes (services/seller_details.py).
History:  MEH-4467 (creation).
"""

from pydantic import BaseModel


class SellerDetailsOut(BaseModel):
    """Who sells: name, dealer or ID number (None = not saved yet), city, and the
    address the owner typed for this list (None = the city alone)."""

    name: str
    number: str | None
    city: str | None
    address: str | None = None
