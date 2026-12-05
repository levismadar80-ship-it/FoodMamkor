"""
Module:   leads_sync (schemas)
Purpose:  The exact shape GET /internal/leads-sync may answer with, so a new
          field (an email, an owner's name) cannot leak to the leads sheet by
          being added to a dict (MEH-4310).
Does NOT: build the rows — services/leads_sync.py does.
History:  MEH-4310 (creation).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict


class LeadsSyncBusiness(BaseModel):
    # forbid: a key the service adds without a field here fails loudly.
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    slug: str | None
    kind: str
    status: str
    phones: list[str]
    has_owner: bool
    draft_missing: list[str]
    claim_link: Literal["owner", "active", "expired", "none"]
    live_url: str | None
    created_at: str | None
    updated_at: str | None


class LeadsSyncOut(BaseModel):
    generated_at: str
    count: int
    businesses: list[LeadsSyncBusiness]
