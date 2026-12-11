"""
Module:   leads_sync (router)
Purpose:  GET /internal/leads-sync — the snapshot the leads Google Sheet pulls
          every 30 minutes, behind a shared secret (MEH-4310).
Touches:  nothing beyond services/leads_sync.py (read only).
Does NOT: build the snapshot (services/leads_sync.py), write anything, or use
          the user JWT — an Apps Script cannot pass the fingerprint binding
          that get_current_user enforces, so admin routes are out of reach.
Related:  backend/app/routers/whatsapp_webhook.py:158 (the same fail-closed,
          constant-time secret check) · backend/app/config.py leads_sync_token.
History:  MEH-4310 (creation); MEH-4536 (leads).
"""

from __future__ import annotations

import hmac
import logging
from datetime import timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.rate_limit import limiter
from app.schemas.leads_sync import LeadsSyncOut
from app.services.leads_sync import leads_list, leads_snapshot
from app.utils.clock import utc_now

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/internal", tags=["internal"])


# MEH-4310: the same floor as EDGE_SECRET_MIN_LEN (rate_limit.py:94); a
# shorter value is treated as unset, so a placeholder never opens the route.
MIN_TOKEN_LEN = 32
NO_STORE = {"Cache-Control": "no-store"}


def _check_token(given: str | None) -> None:
    expected = settings.leads_sync_token.strip()
    if len(expected) < MIN_TOKEN_LEN:
        # Off until the secret is set: look like a route that does not exist.
        raise HTTPException(status_code=404, detail="Not Found")
    # REUSES: backend/app/routers/whatsapp_webhook.py:161 — bytes, because
    # compare_digest raises on a non-ASCII str.
    if not given or not hmac.compare_digest(given.encode(), expected.encode()):
        logger.warning("[LEADS_SYNC] rejected — bad or missing token")
        raise HTTPException(status_code=401, detail="Unauthorized", headers=NO_STORE)


@router.get("/leads-sync", response_model=LeadsSyncOut)
@limiter.limit("10/minute")
def leads_sync(
    request: Request,
    response: Response,
    x_leads_sync_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> LeadsSyncOut:
    """Every business on the site with its status, owner and claim-link state,
    and every outreach lead (MEH-4536) without its suggester.

    Header `X-Leads-Sync-Token` must equal `LEADS_SYNC_TOKEN`. No email and no
    owner name in the answer; phones are there because the sheet matches rows
    by phone.
    """
    _check_token(x_leads_sync_token)
    response.headers["Cache-Control"] = "no-store"
    rows = leads_snapshot(db)
    leads = leads_list(db)
    return LeadsSyncOut(
        generated_at=utc_now().replace(tzinfo=timezone.utc).isoformat(),
        count=len(rows),
        businesses=rows,
        leads_count=len(leads),
        leads=leads,
    )
