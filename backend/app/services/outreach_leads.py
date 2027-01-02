# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   outreach_leads
Purpose:  The outreach leads: their statuses, the values saved and the pages that match.
Does NOT: hold a route; routers/admin_outreach.py does.
Related:  backend/app/routers/admin_outreach.py.
History:  Moved out of routers/admin_outreach.py, unchanged, because other files use it too (MEH-4467).
"""

import secrets
from datetime import timedelta
from typing import Any
from uuid import UUID

from app.api_errors import api_error_detail
from app.models.models import OutreachLead, Producer
from app.schemas.schemas import (
    OutreachLeadCreate,
    OutreachLeadOut,
    OutreachLeadUpdate,
    OutreachMatchingPage,
)
from app.services.business_identity import identity_matches_many, identity_of
from app.services.listing_delivery_filters import _city_matches
from app.utils.clock import utc_now
from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

# In the order the admin page lists them (frontend/lib/server-lists.js).
VALID_STATUSES = ("new", "contacted", "replied", "registered", "declined")


PREFILL_TTL_DAYS = 30


# A lead still worth matching to a page: after `registered` or `declined`
# the admin is done with it, and the scan would be wasted work.
OPEN_STATUSES = ("new", "contacted", "replied")


SELF_REQUEST_SOURCE = "self_request"


# MEH-2633: the status a lead must be in before its suggester can be thanked.
# The promise in the copy is "they joined", so anything earlier would be a
# thank-you for something that has not happened.
THANKABLE_STATUS = "registered"


def _norm(s: str | None) -> str:
    """Trim + lowercase for soft uniqueness checks."""
    return (s or "").strip().lower()


def _with_matching_pages(
    db: Session, leads: list[OutreachLead]
) -> list[OutreachLeadOut]:
    """Each open lead with the business page that matches it, so the admin
    sees «טיוטה מתאימה» next to a business that asked for a sample page.
    REUSES: services/admin_create_duplicates.py — the same identity keys the
    «new business» form's duplicate check compares.
    """
    candidates = {
        lead.id: identity_of(
            phones=[lead.phone],  # type: ignore[list-item]
            instagram=lead.instagram,  # type: ignore[arg-type]
            website=lead.website,  # type: ignore[arg-type]
        )
        for lead in leads
        if (lead.status or "new") in OPEN_STATUSES
    }
    matches = identity_matches_many(db, candidates)
    page_kind = _kinds(db, {m.producer_id for found in matches.values() for m in found})
    out = []
    for lead in leads:
        row = OutreachLeadOut.model_validate(lead)
        found = matches.get(lead.id) or []
        if found:
            # MEH-4399 review: prefer the ownerless draft over a live or owned
            # page that shares a signal — only that row can get a /v/ link.
            # MEH-4900: a request anyone can send proves nothing by the link it
            # names, so there the phone has to be the page's own.
            asked = bool(lead.source == SELF_REQUEST_SOURCE)

            def sendable(m: Any, asked: bool = asked) -> bool:
                return (
                    m.status == "draft"
                    and (not asked or "phone" in m.reasons)
                    and m.owner_email is None
                    and page_kind.get(m.producer_id) == "producer"
                )

            best = next((m for m in found if sendable(m)), found[0])
            row.matching_draft = OutreachMatchingPage(
                id=best.producer_id,
                name=best.name,
                status=best.status,
                sendable=sendable(best),
            )
        out.append(row)
    return out


def _kinds(db: Session, ids: set[UUID]) -> dict[UUID, str | None]:
    """kind of each matched page, in one query (organizer rows have no /v/)."""
    if not ids:
        return {}
    rows = db.query(Producer.id, Producer.kind).filter(Producer.id.in_(ids)).all()
    return {pid: kind for pid, kind in rows}


def existing_lead(
    db: Session, name: str | None, city: str | None
) -> OutreachLead | None:
    """The lead with the same name and town, if any: the soft-unique rule of
    `create_lead`, shared with the admin MCP preview. No town matches only a
    lead with no town."""
    name_n = _norm(name)
    if not name_n:
        return None
    same_town = (
        _city_matches(OutreachLead.city, city)
        if city and city.strip()
        else func.coalesce(OutreachLead.city, "") == ""
    )
    return (
        db.query(OutreachLead)
        .filter(func.lower(OutreachLead.name) == name_n)
        .filter(same_town)
        .first()
    )


def lead_values(data: OutreachLeadCreate) -> dict[str, Any]:
    """The values a new lead is saved with: trimmed, «@» dropped from
    Instagram, empty as None. The admin MCP preview shows exactly these."""
    return {
        "name": data.name.strip(),
        "phone": (data.phone or "").strip() or None,
        "instagram": (data.instagram or "").strip().lstrip("@") or None,
        "website": (data.website or "").strip() or None,
        "city": (data.city or "").strip() or None,
        "category": (data.category or "").strip() or None,
        "notes": data.notes,
    }


def add_lead(data: OutreachLeadCreate, db: Session) -> OutreachLeadOut | OutreachLead:
    existing = existing_lead(db, data.name, data.city)
    if existing:
        raise HTTPException(
            status_code=409,
            detail={
                "error": "duplicate_lead",
                "existing_id": str(existing.id),
                "message": "ליד עם שם + עיר זה כבר קיים",
            },
        )

    lead = OutreachLead(**lead_values(data), source="manual", status="new")
    db.add(lead)
    db.commit()
    db.refresh(lead)
    return lead


def change_lead(
    lead_id: UUID, data: OutreachLeadUpdate, db: Session
) -> OutreachLeadOut | OutreachLead:
    lead = db.query(OutreachLead).filter(OutreachLead.id == lead_id).first()
    if not lead:
        raise HTTPException(
            status_code=404, detail=api_error_detail("lead_not_found", "ליד לא נמצא")
        )

    if data.status is not None:
        if data.status not in VALID_STATUSES:
            raise HTTPException(
                status_code=400,
                detail=api_error_detail("lead_status_invalid", "סטטוס לא תקין"),
            )

    payload = data.model_dump(exclude_unset=True)
    # MEH-2638: stamp the move itself, not the edit. Setting the same status
    # again, or editing a phone, leaves the 180-day suggester clock alone.
    if payload.get("status") is not None and payload["status"] != lead.status:
        lead.status_changed_at = utc_now()  # type: ignore[assignment]
    for field, value in payload.items():
        setattr(lead, field, value)

    db.commit()
    db.refresh(lead)
    return lead


def new_prefill_token(lead_id: UUID, db: Session) -> OutreachLeadOut | OutreachLead:
    lead = db.query(OutreachLead).filter(OutreachLead.id == lead_id).first()
    if not lead:
        raise HTTPException(
            status_code=404, detail=api_error_detail("lead_not_found", "ליד לא נמצא")
        )

    # secrets.token_urlsafe(32) → ~43 chars URL-safe base64.
    lead.prefill_token = secrets.token_urlsafe(32)  # type: ignore[assignment]
    lead.prefill_token_expires_at = utc_now() + timedelta(days=PREFILL_TTL_DAYS)  # type: ignore[assignment]
    db.commit()
    db.refresh(lead)
    return lead
