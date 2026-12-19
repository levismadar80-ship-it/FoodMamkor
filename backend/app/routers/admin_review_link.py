"""
Module:   admin_review_link
Purpose:  Let an admin mint an approved business's «request a review» link, so
          she can send it to the owner ready-made (MEH-4026). The same URL the
          owner gets from «בקשו ביקורת מלקוחה» on her dashboard.
Touches:  nothing (reads one Producer row, signs a JWT). No DB write.
Does NOT: build the URL or sign the token — services/review_invite.py does,
          for the owner route too (one builder, MEH-3620). Does not verify a
          token: routers/reviews.py does, when a customer submits.
Related:  routers/producer_me_review.py get_review_invite_link (the owner's
          route, same approved-only rule) · auth.py create_review_invite_token
History:  MEH-4026 (creation).
"""

from datetime import timedelta, timezone
from uuid import UUID

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.auth import REVIEW_INVITE_TTL_DAYS, require_admin
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.schemas.reviews import AdminReviewInviteLinkOut
from app.services.review_invite import review_invite_url
from app.utils.clock import utc_now
from app.api_errors import api_error_detail

router = APIRouter(prefix="/admin/producers", tags=["admin"])
logger = structlog.get_logger("admin_review_link")


@router.post("/{producer_id}/review-link", response_model=AdminReviewInviteLinkOut)
# REUSES: backend/app/routers/producer_draft_preview.py:108 — admin mint, 30/hour.
@limiter.limit("30/hour")
def create_admin_review_link(
    request: Request,
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminReviewInviteLinkOut:
    """The business's 30-day review-invite URL, for an approved business only
    (the page the link opens is live only then — same rule as the owner's
    route). A fresh call re-mints; earlier links keep working until expiry."""
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if not producer:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("business_not_found", "בית העסק לא נמצא"),
        )
    if producer.status != "approved":
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "review_request_link_needs_approved",
                "קישור לבקשת ביקורת זמין רק לעסק מאושר",
            ),
        )
    # Read before minting so the shown date is never later than the token's exp.
    # Aware UTC, like share_links.py:85 — a naive value reaches the browser
    # without «Z» and is read as local time.
    expires_at = utc_now().replace(tzinfo=timezone.utc) + timedelta(
        days=REVIEW_INVITE_TTL_DAYS
    )
    url = review_invite_url(producer)
    # MEH-4026: ids only — the URL carries a working token.
    logger.info(
        "review_link.admin_minted",
        producer_id=str(producer_id),
        admin_id=str(user.id),
    )
    return AdminReviewInviteLinkOut(url=url, expires_at=expires_at)
