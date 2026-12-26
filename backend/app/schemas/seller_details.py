# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   schemas/seller_details
Purpose:  The answer of the four `…/seller` routes (services/seller_details.py).
History:  MEH-4467 (creation).
"""

from pydantic import BaseModel


class SellerDetailsOut(BaseModel):
    """Who sells: name, dealer or ID number (None = not saved yet), city."""

    name: str
    number: str | None
    city: str | None
