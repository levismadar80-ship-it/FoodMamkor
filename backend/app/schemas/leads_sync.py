"""
Module:   leads_sync (schemas)
Purpose:  The exact shape GET /internal/leads-sync may answer with, so a new
          field (an email, an owner's name) cannot leak to the leads sheet by
          being added to a dict (MEH-4310).
Does NOT: build the rows — services/leads_sync.py does.
History:  MEH-4310 (creation); MEH-4536 (outreach leads).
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


class LeadsSyncLead(BaseModel):
    """A prospect from outreach_leads (MEH-4536): a visitor's suggestion
    («community»), a business asking for its own page («self_request») or one
    typed in the admin («manual»). The suggester's name and email are a
    private person's, not the lead's, so they have no field here."""

    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    city: str | None
    phones: list[str]
    instagram: str | None
    website: str | None
    source: str
    status: str
    reason: str | None
    notes: str | None
    created_at: str | None
    updated_at: str | None


class LeadsSyncOut(BaseModel):
    generated_at: str
    # `count` is the number of businesses: the script refuses a payload whose
    # count and list disagree, so leads have their own pair (MEH-4536).
    count: int
    businesses: list[LeadsSyncBusiness]
    leads_count: int
    leads: list[LeadsSyncLead]
