"""
Module:   leads_sync
Purpose:  One snapshot of every business on the site, shaped for the leads
          Google Sheet, so the sheet follows the site without anyone copying
          status by hand (MEH-4310).
Touches:  producers, users, share_links, outreach_leads (read only, a fixed number of queries
          whatever the number of businesses).
Does NOT: check the caller's secret (routers/leads_sync.py does), write
          anything, or decide what a draft is missing —
          services/admin_draft_missing.py and submission_gate are the one
          definition, reused here.
Related:  backend/app/services/admin_producer_reads.py:40 (attach_has_owner) ·
          backend/app/services/admin_draft_missing.py:28 ·
          backend/app/services/indexnow.py:51 (producer_urls, the live URL).
History:  MEH-4310 (creation); MEH-4536 (leads_list: outreach leads, so a
          lead that came in through the site reaches the sheet).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from app.auth import PRODUCER_CLAIM_TTL_DAYS
from app.models import Producer
from app.models.admin_ops import OutreachLead
from app.models.share_links import ShareLink
from app.schemas.leads_sync import LeadsSyncBusiness, LeadsSyncLead
from app.services.admin_draft_missing import attach_draft_missing
from app.services.admin_producer_reads import attach_has_owner
from app.services.indexnow import producer_urls
from app.utils.phone import international_digits, local_digits
from app.utils.clock import utc_now
from app.models.utc_datetime import as_utc

ClaimLink = Literal["owner", "active", "expired", "none"]

# The four claim-link states the sheet's column AF maps to its dropdown.
CLAIM_OWNER: ClaimLink = "owner"  # an account owns the page
CLAIM_ACTIVE: ClaimLink = "active"  # a link was sent and still works
CLAIM_EXPIRED: ClaimLink = "expired"  # a link was sent and expired
CLAIM_NONE: ClaimLink = "none"  # no link was ever sent


def _local_digits(phone: str | None) -> str | None:
    """«+972 50-123-4567» → «0501234567»: the form the sheet compares on.

    # REUSES: backend/app/utils/phone.py local_digits (MEH-4449) — mobile or
    landline. A foreign number goes out as calling code + national digits,
    and input that is not a phone number as its bare digits.
    """
    if not phone:
        return None
    # MEH-4449: any number of the market, mobile or landline, in its home
    # form; a foreign one as calling code + national digits.
    local = local_digits(phone)
    if local:
        return local
    digits = international_digits(phone) or "".join(ch for ch in phone if ch.isdigit())
    return digits or None


def _claim_expiries(db: Session, ids: list[Any]) -> dict[Any, datetime]:
    """Latest claim short-link expiry per business, in ONE query."""
    if not ids:
        return {}
    rows = (
        db.query(ShareLink.producer_id, func.max(ShareLink.expires_at))
        .filter(ShareLink.producer_id.in_(ids), ShareLink.scope == "producer_claim")
        .group_by(ShareLink.producer_id)
        .all()
    )
    return {pid: exp for pid, exp in rows}


def _link_can_work(p: Any) -> bool:
    """The page states in which /c/<code> still hands the page over —
    routers/producer_claim.py:141 `_claim_link_usable`, minus its owner check
    (has_owner is answered first). Hide and reject clear claim_link_sent_at
    but leave the share_links row, so its expiry alone would say «active»."""
    if p.status == "draft":
        return True
    return bool(
        p.status == "approved"
        and p.owner_invite_consent_note
        and p.claim_link_sent_at is not None
    )


def _claim_state(p: Any, expiry: datetime | None, now: datetime) -> ClaimLink:
    """owner | active | expired | none. «expired» also covers a revoked link
    (revoke_share_codes sets expires_at to now) and a link the page's state
    no longer honours."""
    if p.has_owner:
        return CLAIM_OWNER
    if expiry is None:
        # A link minted before short links (MEH-3896) left only the stamp; its
        # JWT lived PRODUCER_CLAIM_TTL_DAYS.
        sent = getattr(p, "claim_link_sent_at", None)
        if sent is None:
            return CLAIM_NONE
        if sent.tzinfo is not None:  # stamp is tz-aware; share_links is naive UTC
            sent = sent.astimezone(timezone.utc)
        expiry = sent + timedelta(days=PRODUCER_CLAIM_TTL_DAYS)
    return CLAIM_ACTIVE if expiry > now and _link_can_work(p) else CLAIM_EXPIRED


def _iso(value: datetime | None) -> str | None:
    """UTC with an explicit offset, so Apps Script never reads it as local."""
    if value is None:
        return None
    if value.tzinfo is None:  # naive columns here are UTC (utc_now)
        value = as_utc(value)
    return value.astimezone(timezone.utc).isoformat()


def _cell(value: str | None) -> str | None:
    """Text a person typed, as Google Sheets shows it and never runs it: a
    value that starts like a formula gets the apostrophe Sheets uses for
    plain text."""
    return f"'{value}" if value and value[0] in "=+-\t\r" else value


def _sheet_row(p: Any, claim: ClaimLink) -> LeadsSyncBusiness:
    urls = producer_urls(p) if p.status == "approved" else []
    phones = [
        d for d in (_local_digits(p.phone), _local_digits(p.secondary_phone)) if d
    ]
    return LeadsSyncBusiness(
        id=str(p.id),
        name=_cell(p.name) or "",
        slug=p.slug,
        kind=p.kind,
        status=p.status,
        phones=phones,
        has_owner=bool(p.has_owner),
        draft_missing=list(getattr(p, "draft_missing", None) or []),
        claim_link=claim,
        live_url=urls[0] if urls else None,
        created_at=_iso(p.created_at),
        updated_at=_iso(p.updated_at),
    )


def leads_snapshot(db: Session) -> list[LeadsSyncBusiness]:
    """Every non-test business, oldest first. No email, no owner name: the
    sheet needs status, not identity (MEH-4310)."""
    producers = (
        db.query(Producer)
        .options(
            # What submission_missing_items reads for a claimed draft.
            selectinload(Producer.products),
            selectinload(Producer.categories),
            selectinload(Producer.locations),
            # _has_location reads it for a delivery-only business.
            selectinload(Producer.delivery_areas),
        )
        .filter(Producer.is_test.is_(False))
        .order_by(Producer.created_at, Producer.id)
        .all()
    )
    attach_has_owner(db, producers)
    # DO NOT reorder — attach_draft_missing reads has_owner (its docstring).
    attach_draft_missing(db, producers)
    expiries = _claim_expiries(db, [p.id for p in producers])
    now = utc_now()
    return [_sheet_row(p, _claim_state(p, expiries.get(p.id), now)) for p in producers]


def leads_list(db: Session) -> list[LeadsSyncLead]:
    """Every outreach lead, oldest first, for the sheet (MEH-4536).

    The sheet is the one place leads are worked; outreach_leads is where the
    site's forms land. Nothing of the suggester (name, email, opt-in) and no
    prefill token goes out: LeadsSyncLead has no field for them."""
    # Any: Column[...] attributes read as plain values on an instance.
    rows: list[Any] = (
        db.query(OutreachLead).order_by(OutreachLead.created_at, OutreachLead.id).all()
    )
    return [
        LeadsSyncLead(
            id=str(r.id),
            name=_cell(r.name) or "",
            city=_cell(r.city),
            phones=[d for d in [_local_digits(r.phone)] if d],
            instagram=_cell(r.instagram),
            website=_cell(r.website),
            source=r.source or "manual",
            status=r.status or "new",
            reason=_cell(r.suggestion_reason),
            notes=_cell(r.notes),
            created_at=_iso(r.created_at),
            updated_at=_iso(r.updated_at),
        )
        for r in rows
    ]
