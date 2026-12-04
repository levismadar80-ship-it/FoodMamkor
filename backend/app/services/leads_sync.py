"""
Module:   leads_sync
Purpose:  One snapshot of every business on the site, shaped for the leads
          Google Sheet, so the sheet follows the site without anyone copying
          status by hand (MEH-4310).
Touches:  producers, users, share_links (read only, a fixed number of queries
          whatever the number of businesses).
Does NOT: check the caller's secret (routers/leads_sync.py does), write
          anything, or decide what a draft is missing —
          services/admin_draft_missing.py and submission_gate are the one
          definition, reused here.
Related:  backend/app/services/admin_producer_reads.py:40 (attach_has_owner) ·
          backend/app/services/admin_draft_missing.py:28 ·
          backend/app/services/indexnow.py:51 (producer_urls, the live URL).
History:  MEH-4310 (creation).
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from app.auth import PRODUCER_CLAIM_TTL_DAYS
from app.models import Producer
from app.models.share_links import ShareLink
from app.services.admin_draft_missing import attach_draft_missing
from app.services.admin_producer_reads import attach_has_owner
from app.services.indexnow import producer_urls
from app.utils.clock import utc_now

_NON_DIGIT = re.compile(r"\D")

# The four claim-link states the sheet's column AF maps to its dropdown.
CLAIM_OWNER = "owner"  # an account owns the page
CLAIM_ACTIVE = "active"  # a link was sent and still works
CLAIM_EXPIRED = "expired"  # a link was sent and expired
CLAIM_NONE = "none"  # no link was ever sent


def _local_digits(phone: str | None) -> str | None:
    """«+972 50-123-4567» → «0501234567»: the form the sheet compares on."""
    if not phone:
        return None
    digits = _NON_DIGIT.sub("", phone)
    if digits.startswith("972"):
        digits = "0" + digits[3:]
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


def _claim_state(p: Any, expiry: datetime | None, now: datetime) -> str:
    if p.has_owner:
        return CLAIM_OWNER
    if expiry is None:
        # A link minted before short links (MEH-3896) left only the stamp; its
        # JWT lived PRODUCER_CLAIM_TTL_DAYS.
        sent = getattr(p, "claim_link_sent_at", None)
        if sent is None:
            return CLAIM_NONE
        if sent.tzinfo is not None:  # stamp is tz-aware; share_links is naive UTC
            sent = sent.astimezone(timezone.utc).replace(tzinfo=None)
        expiry = sent + timedelta(days=PRODUCER_CLAIM_TTL_DAYS)
    return CLAIM_ACTIVE if expiry > now else CLAIM_EXPIRED


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _sheet_row(p: Any, claim: str) -> dict[str, Any]:
    urls = producer_urls(p) if p.status == "approved" else []
    phones = [
        d for d in (_local_digits(p.phone), _local_digits(p.secondary_phone)) if d
    ]
    return {
        "id": str(p.id),
        "name": p.name,
        "slug": p.slug,
        "kind": p.kind,
        "status": p.status,
        "phones": phones,
        "has_owner": bool(p.has_owner),
        "draft_missing": list(getattr(p, "draft_missing", None) or []),
        "claim_link": claim,
        "live_url": urls[0] if urls else None,
        "created_at": _iso(p.created_at),
        "updated_at": _iso(p.updated_at),
    }


def leads_snapshot(db: Session) -> list[dict[str, Any]]:
    """Every non-test business, oldest first. No email, no owner name: the
    sheet needs status, not identity (MEH-4310)."""
    producers = (
        db.query(Producer)
        .options(
            # What submission_missing_items reads for a claimed draft.
            selectinload(Producer.products),
            selectinload(Producer.categories),
            selectinload(Producer.locations),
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
