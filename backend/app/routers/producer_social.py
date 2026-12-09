# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3326 PR). mypy run clean on it by hand.
"""
Module:   routers/producer_social
Purpose:  The owner's toggle «פרסום באינסטגרם של מהמקור» and the admin's
          record of a «כן» given over WhatsApp (MEH-3326).
Touches:  producers.social_consent_*; social_posts (cancels a queued post).
Does NOT: take consent at registration or claim (auth_register_producer.py,
          producer_claim.py call the same service), or make posts (MEH-3327).
Related:  backend/app/services/social_consent.py ·
          backend/app/schemas/social_consent.py.
History:  MEH-3326 (creation, 09/12/2026).
"""

from __future__ import annotations

import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.schemas.social_consent import SocialConsentIn, SocialConsentOut
from app.services.social_consent import has_queued_post, set_consent

log = logging.getLogger(__name__)

router = APIRouter(tags=["producer-social"])


def _business_or_404(db: Session, producer_id: object, *, lock: bool = False) -> Producer:
    # REUSES: backend/app/routers/producer_video.py _locked_producer
    q = db.query(Producer).filter(Producer.id == producer_id)
    p = (q.with_for_update() if lock else q).first()
    if p is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("video_business_not_found", "בית עסק לא נמצא"),
        )
    return p


def _view(db: Session, p: Producer) -> SocialConsentOut:
    return SocialConsentOut(
        on=p.social_consent_at is not None,
        source=p.social_consent_source,
        at=p.social_consent_at,
        queued_post=has_queued_post(db, p),
    )


@router.get("/producers/me/social-consent", response_model=SocialConsentOut)
@limiter.limit("60/minute")
def get_my_social_consent(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> SocialConsentOut:
    return _view(db, _business_or_404(db, user.producer_id))


@router.put("/producers/me/social-consent", response_model=SocialConsentOut)
@limiter.limit("10/minute")
def set_my_social_consent(
    request: Request,
    body: SocialConsentIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> SocialConsentOut:
    p = _business_or_404(db, user.producer_id, lock=True)
    set_consent(db, p, on=body.on, source="dashboard")
    db.commit()
    return _view(db, p)


@router.put(
    "/admin/producers/{producer_id}/social-consent", response_model=SocialConsentOut
)
@limiter.limit("60/minute")
def admin_set_social_consent(
    request: Request,
    producer_id: UUID,
    body: SocialConsentIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SocialConsentOut:
    """The admin records the owner's «כן» (or «לא») from WhatsApp."""
    p = _business_or_404(db, producer_id, lock=True)
    set_consent(db, p, on=body.on, source="whatsapp_admin")
    db.commit()
    log.info("[SOCIAL] admin set consent=%s for %s by %s", body.on, p.id, user.id)
    return _view(db, p)
