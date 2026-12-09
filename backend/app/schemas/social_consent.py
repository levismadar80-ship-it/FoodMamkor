# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3326 PR). mypy run clean on it by hand.
"""
Module:   schemas/social_consent
Purpose:  Request and response shapes for a business's consent to a post on
          Mehamakor's Instagram and Facebook (MEH-3326).
Does NOT: change anything (services/social_consent.py).
History:  MEH-3326 (creation, 09/12/2026).
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class SocialConsentIn(BaseModel):
    on: bool


class SocialConsentOut(BaseModel):
    on: bool
    # register | claim | dashboard | whatsapp_admin; None when off.
    source: str | None = None
    at: datetime | None = None
    # A post waits in the queue (turning consent off cancels it).
    queued_post: bool = False
